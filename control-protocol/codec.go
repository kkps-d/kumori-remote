package protocol

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"reflect"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// Decode validates a single text frame. Connection state, snapshot assembly and
// admission policy belong to the peers, not this stateless codec.
func Decode(data []byte) (any, error) {
	originalSize := len(data)
	if len(data) > MaxMessageBytes || !utf8.Valid(data) {
		return nil, fmt.Errorf("invalid text frame size or UTF-8")
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	if err := uniqueValue(dec, 0); err != nil {
		return nil, err
	}
	if _, err := dec.Token(); err != io.EOF {
		return nil, fmt.Errorf("expected exactly one JSON object")
	}
	var envelope map[string]json.RawMessage
	if err := json.Unmarshal(data, &envelope); err != nil || envelope == nil {
		return nil, fmt.Errorf("expected a JSON object")
	}
	var kind string
	if err := json.Unmarshal(envelope["type"], &kind); err != nil {
		return nil, fmt.Errorf("missing message type")
	}
	var message any
	switch kind {
	case "hello":
		message = &Hello{}
	case "welcome":
		message = &Welcome{}
	case "snapshot.begin":
		message = &SnapshotBegin{}
	case "snapshot.page":
		message = &SnapshotPage{}
	case "snapshot.end":
		message = &SnapshotEnd{}
	case "snapshot.ack":
		message = &SnapshotAck{}
	case "update":
		message = &Update{}
	case "command":
		message = &CommandMessage{}
	case "result":
		message = &Result{}
	case "lookup":
		message = &Lookup{}
	case "lookup.result":
		message = &LookupResult{}
	case "resync":
		message = &Resync{}
	case "error":
		message = &Error{}
	default:
		return nil, fmt.Errorf("unknown message type %q", kind)
	}
	if err := shape(data, reflect.TypeOf(message), kind == "command", false); err != nil {
		return nil, err
	}
	data, err := knownJSON(data, reflect.TypeOf(message))
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(data, message); err != nil {
		return nil, err
	}
	if command, ok := message.(*CommandMessage); ok && command.Operation == Stop {
		var members map[string]json.RawMessage
		_ = json.Unmarshal(envelope["command"], &members)
		for name := range members {
			if name != "commandId" && name != "workloadId" && name != "expiresAt" {
				return nil, fmt.Errorf("stop has unsupported member %s", name)
			}
		}
	}
	if err := validate(message); err != nil {
		return nil, err
	}
	if page, ok := message.(*SnapshotPage); ok {
		if originalSize > MaxPageBytes {
			return nil, fmt.Errorf("snapshot page exceeds limit")
		}
		var itemType reflect.Type
		switch page.Collection {
		case "users":
			itemType = reflect.TypeFor[User]()
		case "workloads":
			itemType = reflect.TypeFor[Workload]()
		case "catalog":
			itemType = reflect.TypeFor[CatalogEntry]()
		}
		for i, raw := range page.Items {
			if err := shape(raw, itemType, false, false); err != nil {
				return nil, err
			}
			item := reflect.New(itemType).Interface()
			raw, err := knownJSON(raw, itemType)
			if err != nil {
				return nil, err
			}
			page.Items[i] = raw
			if err := json.Unmarshal(raw, item); err != nil {
				return nil, err
			}
			if err := validate(item); err != nil {
				return nil, err
			}
		}
	}
	return message, nil
}

// Encode applies the same validation as Decode, including required/null fields.
func Encode(message any) ([]byte, error) {
	data, err := json.Marshal(message)
	if err != nil {
		return nil, err
	}
	if _, err := Decode(data); err != nil {
		return nil, err
	}
	return data, nil
}

func uniqueValue(dec *json.Decoder, depth int) error {
	if depth > MaxJSONDepth {
		return fmt.Errorf("JSON nesting exceeds limit")
	}
	token, err := dec.Token()
	if err != nil {
		return err
	}
	delim, ok := token.(json.Delim)
	if !ok {
		return nil
	}
	switch delim {
	case '{':
		seen := map[string]bool{}
		for dec.More() {
			token, err := dec.Token()
			if err != nil {
				return err
			}
			key, ok := token.(string)
			if !ok || seen[key] {
				return fmt.Errorf("duplicate or invalid JSON key")
			}
			seen[key] = true
			if err := uniqueValue(dec, depth+1); err != nil {
				return err
			}
		}
	case '[':
		for dec.More() {
			if err := uniqueValue(dec, depth+1); err != nil {
				return err
			}
		}
	default:
		return fmt.Errorf("unexpected JSON delimiter")
	}
	_, err = dec.Token()
	return err
}

func fields(t reflect.Type, out map[string]reflect.StructField) {
	for i := 0; i < t.NumField(); i++ {
		field := t.Field(i)
		if field.Anonymous {
			fields(field.Type, out)
			continue
		}
		name := strings.Split(field.Tag.Get("json"), ",")[0]
		if name != "" && name != "-" {
			out[name] = field
		}
	}
}
func shape(raw []byte, t reflect.Type, strict, nullable bool) error {
	if bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
		if nullable {
			return nil
		}
		return fmt.Errorf("unexpected null")
	}
	for t.Kind() == reflect.Pointer {
		t = t.Elem()
	}
	if t == reflect.TypeFor[time.Time]() {
		var value string
		if err := json.Unmarshal(raw, &value); err != nil || !strings.HasSuffix(value, "Z") {
			return fmt.Errorf("time must be UTC RFC3339")
		}
		parsed, err := time.Parse(time.RFC3339Nano, value)
		if err != nil || parsed.IsZero() {
			return fmt.Errorf("invalid time")
		}
		return nil
	}
	if t == reflect.TypeFor[json.RawMessage]() {
		return nil
	}
	switch t.Kind() {
	case reflect.Struct:
		var object map[string]json.RawMessage
		if err := json.Unmarshal(raw, &object); err != nil || object == nil {
			return fmt.Errorf("expected object")
		}
		known := map[string]reflect.StructField{}
		fields(t, known)
		for name, field := range known {
			value, ok := object[name]
			if !ok {
				if field.Tag.Get("required") == "true" {
					return fmt.Errorf("missing %s", name)
				}
				continue
			}
			if err := shape(value, field.Type, strict, field.Tag.Get("nullable") == "true"); err != nil {
				return fmt.Errorf("%s: %w", name, err)
			}
		}
		if strict {
			for name := range object {
				if _, ok := known[name]; !ok {
					return fmt.Errorf("unknown command member %s", name)
				}
			}
		}
	case reflect.Slice:
		var values []json.RawMessage
		if err := json.Unmarshal(raw, &values); err != nil {
			return err
		}
		for _, value := range values {
			if err := shape(value, t.Elem(), strict, false); err != nil {
				return err
			}
		}
	case reflect.Map:
		var values map[string]json.RawMessage
		if err := json.Unmarshal(raw, &values); err != nil {
			return err
		}
		for _, value := range values {
			if err := shape(value, t.Elem(), strict, false); err != nil {
				return err
			}
		}
	default:
		if err := json.Unmarshal(raw, reflect.New(t).Interface()); err != nil {
			return err
		}
	}
	return nil
}

func validate(value any) error {
	reflected := reflect.ValueOf(value)
	if reflected.IsValid() && reflected.Kind() == reflect.Struct {
		pointer := reflect.New(reflected.Type())
		pointer.Elem().Set(reflected)
		return validate(pointer.Interface())
	}
	// Validate identifiers and observation counters in nested projections as well.
	v := reflect.ValueOf(value)
	if v.Kind() == reflect.Pointer {
		if v.IsNil() {
			return nil
		}
		v = v.Elem()
	}
	if v.Type() == reflect.TypeFor[time.Time]() {
		return nil
	}
	if v.Kind() == reflect.Struct {
		t := v.Type()
		for i := 0; i < v.NumField(); i++ {
			field, fv := t.Field(i), v.Field(i)
			name := strings.Split(field.Tag.Get("json"), ",")[0]
			switch name {
			case "authorityId", "stateId", "bootId", "frontDeskId", "connectionId", "snapshotId", "requestId", "commandId", "workloadId", "userId", "softwareId", "softwareVersion":
				if fv.String() != "" || field.Tag.Get("required") == "true" {
					if !ValidID(fv.String()) {
						return fmt.Errorf("invalid %s", name)
					}
				}
			case "sequence":
				if fv.Uint() == 0 {
					return fmt.Errorf("sequence must be positive")
				}
			}
			if fv.Kind() == reflect.Struct || fv.Kind() == reflect.Pointer {
				if err := validate(fv.Interface()); err != nil {
					return err
				}
			}
			if fv.Kind() == reflect.Slice && fv.Type() != reflect.TypeFor[json.RawMessage]() {
				for j := 0; j < fv.Len(); j++ {
					if err := validate(fv.Index(j).Interface()); err != nil {
						return err
					}
				}
			}
		}
	}
	switch m := value.(type) {
	case *Error:
		if m.Code == "" || m.Message == "" {
			return fmt.Errorf("error requires code and message")
		}
	case *Hello:
		if m.Kind != "standalone" && m.Kind != "plexus" || m.AgentVersion == "" {
			return fmt.Errorf("invalid hello")
		}
	case *CommandMessage:
		if m.Operation != Play && m.Operation != Stop {
			return fmt.Errorf("invalid operation")
		}
		c := m.Command
		if m.Operation == Play && (!ValidID(c.UserID) || !ValidID(c.SoftwareID) || !ValidID(c.SoftwareVersion) || c.CatalogRevision == "") {
			return fmt.Errorf("play requires user, software, version and revision")
		}
		if m.Operation == Stop && (c.UserID != "" || c.SoftwareID != "" || c.SoftwareVersion != "" || c.CatalogRevision != "" || c.Display != nil) {
			return fmt.Errorf("stop only accepts commandId, workloadId and expiresAt")
		}
	case *Result:
		return validateResult(*m)
	case *SnapshotBegin:
		if m.Counts.Users < 0 || m.Counts.Workloads < 0 || m.Counts.Catalog < 0 {
			return fmt.Errorf("negative collection count")
		}
	case *SnapshotPage:
		if m.Collection != "users" && m.Collection != "workloads" && m.Collection != "catalog" || m.Offset < 0 || len(m.Items) > MaxPageItems {
			return fmt.Errorf("invalid snapshot page")
		}
	case *Update:
		if m.Users == nil && m.Workloads == nil && m.Inventory == nil && m.Report == nil && m.CatalogStatus == nil {
			return fmt.Errorf("empty update")
		}
	case *Lookup:
		if len(m.CommandIDs) == 0 || len(m.CommandIDs) > MaxLookupIDs {
			return fmt.Errorf("invalid lookup size")
		}
		seen := map[string]bool{}
		for _, id := range m.CommandIDs {
			if !ValidID(id) || seen[id] {
				return fmt.Errorf("invalid or duplicate command ID")
			}
			seen[id] = true
		}
	case *LookupResult:
		if len(m.Results) == 0 || len(m.Results) > MaxLookupIDs {
			return fmt.Errorf("invalid lookup result size")
		}
		seen := map[string]bool{}
		for _, entry := range m.Results {
			if seen[entry.CommandID] {
				return fmt.Errorf("duplicate lookup entry")
			}
			seen[entry.CommandID] = true
			if entry.Status == "unknown" {
				if entry.Result != nil {
					return fmt.Errorf("unknown command has a result")
				}
				continue
			}
			if entry.Status != "accepted" && entry.Status != "rejected" || entry.Result == nil {
				return fmt.Errorf("invalid lookup status")
			}
			if entry.Result.CommandID != entry.CommandID || string(entry.Result.Outcome) != entry.Status || entry.Result.ConnectionID != m.ConnectionID || entry.Result.Type != "result" {
				return fmt.Errorf("lookup result identity mismatch")
			}
			if err := validateResult(*entry.Result); err != nil {
				return err
			}
		}
	case *Workload:
		return validateWorkload(*m)
	case *User:
		if strings.TrimSpace(m.DisplayName) == "" || len([]rune(m.DisplayName)) > 100 || strings.ContainsFunc(m.DisplayName, unicode.IsControl) {
			return fmt.Errorf("invalid display name")
		}
	case *Report:
		if m.SampleIntervalSeconds < 1 || m.CPUCores < 0 || m.CPUPercent != nil && (*m.CPUPercent < 0 || *m.CPUPercent > 100) {
			return fmt.Errorf("invalid resource report")
		}
	case *GPU:
		if m.UtilizationPercent != nil && (*m.UtilizationPercent < 0 || *m.UtilizationPercent > 100) {
			return fmt.Errorf("invalid GPU utilization")
		}
	case *CatalogEntry:
		if m.CoverID != "" && !ValidCoverID(m.CoverID) {
			return fmt.Errorf("invalid cover identity")
		}
		if m.SoftwareName == "" || m.SoftwarePlatform == "" {
			return fmt.Errorf("invalid catalog metadata")
		}
		return validDisplay(m.LaunchDefaults)
	case *CatalogStatus:
		if m.Available && m.Revision == "" || (m.Revision == "") != (m.ObservedAt == nil) {
			return fmt.Errorf("catalog revision and last success time must be paired; available catalog requires both")
		}
	}
	return nil
}
func validateWorkload(w Workload) error {
	if w.LocalAgentURL != "" && !ValidLocalAgentURL(w.LocalAgentURL) {
		return fmt.Errorf("invalid local agent URL")
	}
	switch w.State {
	case "preparing", "starting", "running", "stopping", "stopped", "failed":
	default:
		return fmt.Errorf("invalid workload state")
	}
	return validDisplay(w.Display)
}
func validDisplay(d Display) error {
	if d.Width < 320 || d.Width > 16384 || d.Height < 240 || d.Height > 16384 || d.FPS < 1 || d.FPS > 240 {
		return fmt.Errorf("invalid effective display")
	}
	return nil
}
func validateResult(r Result) error {
	if r.Operation != Play && r.Operation != Stop {
		return fmt.Errorf("invalid result operation")
	}
	switch r.Outcome {
	case Accepted:
		if !ValidID(r.WorkloadID) || r.Code != "" || r.Message != "" {
			return fmt.Errorf("invalid acceptance")
		}
		if r.Operation == Play {
			if r.Reused == nil || r.Display == nil {
				return fmt.Errorf("play acceptance requires reuse and display")
			}
			return validDisplay(*r.Display)
		}
		if r.Reused != nil || r.Display != nil {
			return fmt.Errorf("stop acceptance includes play fields")
		}
	case Rejected:
		switch r.Code {
		case RegistryUnavailable, RegistryDenied, ImageUnavailable, InvalidCommand, InvalidDisplay, CommandExpired, CommandConflict, WorkloadIDUsed, WorkloadNotFound, NodeUnavailable, CatalogUnavailable, CatalogChanged, SoftwareUnavailable, UserArchived:
		default:
			return fmt.Errorf("invalid rejection code")
		}
		if r.Message == "" || r.WorkloadID != "" || r.Reused != nil || r.Display != nil {
			return fmt.Errorf("invalid rejection")
		}
	case Unavailable:
		if r.Code != PersistenceFailed || r.Message == "" || r.WorkloadID != "" || r.Reused != nil || r.Display != nil {
			return fmt.Errorf("invalid unavailable result")
		}
	default:
		return fmt.Errorf("invalid outcome")
	}
	return nil
}

// encoding/json matches struct keys case-insensitively. Remove unknown fields
// first so an additive field such as "Ready" cannot overwrite the exact "ready"
// member after validation. Raw page items are projected separately by collection.
func knownJSON(raw []byte, t reflect.Type) ([]byte, error) {
	for t.Kind() == reflect.Pointer {
		t = t.Elem()
	}
	if bytes.Equal(bytes.TrimSpace(raw), []byte("null")) || t == reflect.TypeFor[time.Time]() || t == reflect.TypeFor[json.RawMessage]() {
		return raw, nil
	}
	switch t.Kind() {
	case reflect.Struct:
		var object map[string]json.RawMessage
		if err := json.Unmarshal(raw, &object); err != nil {
			return nil, err
		}
		known := map[string]reflect.StructField{}
		fields(t, known)
		for name, value := range object {
			field, ok := known[name]
			if !ok {
				delete(object, name)
				continue
			}
			clean, err := knownJSON(value, field.Type)
			if err != nil {
				return nil, err
			}
			object[name] = clean
		}
		return json.Marshal(object)
	case reflect.Slice:
		var values []json.RawMessage
		if err := json.Unmarshal(raw, &values); err != nil {
			return nil, err
		}
		for i, value := range values {
			clean, err := knownJSON(value, t.Elem())
			if err != nil {
				return nil, err
			}
			values[i] = clean
		}
		return json.Marshal(values)
	case reflect.Map:
		var values map[string]json.RawMessage
		if err := json.Unmarshal(raw, &values); err != nil {
			return nil, err
		}
		for name, value := range values {
			clean, err := knownJSON(value, t.Elem())
			if err != nil {
				return nil, err
			}
			values[name] = clean
		}
		return json.Marshal(values)
	default:
		return raw, nil
	}
}
