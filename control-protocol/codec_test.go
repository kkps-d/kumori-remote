package protocol

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func fixture(t *testing.T, name string) []byte {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("testdata", name+".json"))
	if err != nil {
		t.Fatal(err)
	}
	return data
}
func TestFixturesRoundTrip(t *testing.T) {
	paths, err := filepath.Glob("testdata/*.json")
	if err != nil {
		t.Fatal(err)
	}
	if len(paths) < 19 {
		t.Fatal("missing message fixtures")
	}
	for _, path := range paths {
		t.Run(filepath.Base(path), func(t *testing.T) {
			data, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			message, err := Decode(data)
			if err != nil {
				t.Fatal(err)
			}
			encoded, err := Encode(message)
			if err != nil {
				t.Fatal(err)
			}
			var want, got any
			_ = json.Unmarshal(data, &want)
			_ = json.Unmarshal(encoded, &got)
			a, _ := json.Marshal(want)
			b, _ := json.Marshal(got)
			if !bytes.Equal(a, b) {
				t.Fatalf("round trip changed fields: %s", b)
			}
		})
	}
}
func TestRejectMalformedFrames(t *testing.T) {
	play := string(fixture(t, "command.play"))
	page := string(fixture(t, "snapshot.page.workloads"))
	for name, data := range map[string]string{
		"duplicate":                strings.Replace(play, `"fps": 45`, `"fps": 45, "fps": 60`, 1),
		"escaped duplicate":        strings.Replace(play, `"fps": 45`, `"fps": 45, "f\u0070s": 60`, 1),
		"unknown command field":    strings.Replace(play, `"fps": 45`, `"fps": 45, "image": "bad"`, 1),
		"unknown envelope field":   strings.Replace(play, `"operation":`, `"extra": true, "operation":`, 1),
		"null override":            strings.Replace(play, `"fps": 45`, `"fps": null`, 1),
		"fractional":               strings.Replace(play, `"fps": 45`, `"fps": 45.5`, 1),
		"missing version":          strings.Replace(play, `"softwareVersion": "0.8.8",`, "", 1),
		"invalid ID":               strings.Replace(play, `"alice"`, `"../alice"`, 1),
		"non-UTC":                  strings.Replace(play, `09:00:00Z`, `09:00:00+00:00`, 1),
		"missing expires":          strings.Replace(play, `"expiresAt": "2026-12-14T09:00:00Z"`, `"nothing": true`, 1),
		"missing boolean":          strings.Replace(string(fixture(t, "result.accepted")), `"reused": false,`, "", 1),
		"null report field":        strings.Replace(string(fixture(t, "update.report")), `"cpuCores": 8`, `"cpuCores": null`, 1),
		"bad enum":                 strings.Replace(page, `"running"`, `"unknown"`, 1),
		"negative sequence":        strings.Replace(page, `"sequence": 1`, `"sequence": -1`, 1),
		"zero sequence":            strings.Replace(page, `"sequence": 1`, `"sequence": 0`, 1),
		"negative offset":          strings.Replace(page, `"offset": 0`, `"offset": -1`, 1),
		"unknown collection":       strings.Replace(page, `"collection": "workloads"`, `"collection": "other"`, 1),
		"missing projection field": strings.Replace(page, `"userId": "alice",`, "", 1),
		"unknown type":             `{"type":"future"}`, "multiple objects": play + play,
		"array": `[]`, "null": `null`, "empty": ``,
		"deep JSON": `{"type":"hello","unknown":` + strings.Repeat("[", 66) + `0` + strings.Repeat("]", 66) + `}`,
		"oversize":  strings.Repeat(" ", MaxMessageBytes+1),
	} {
		t.Run(name, func(t *testing.T) {
			if _, err := Decode([]byte(data)); err == nil {
				t.Fatal("accepted malformed frame")
			}
		})
	}
}
func TestAdditiveFieldsAndStopShape(t *testing.T) {
	data := string(fixture(t, "update"))
	data = strings.Replace(data, `"archived": false`, `"archived": false, "future": {"anything": 1}`, 1)
	if _, err := Decode([]byte(data)); err != nil {
		t.Fatal(err)
	}
	stop := string(fixture(t, "command.stop"))
	stop = strings.Replace(stop, `"command": {`, `"command": {"userId":"",`, 1)
	if _, err := Decode([]byte(stop)); err == nil {
		t.Fatal("stop accepted a play member")
	}
}
func TestLimitsAndLookupConsistency(t *testing.T) {
	var lookup Lookup
	_ = json.Unmarshal(fixture(t, "lookup"), &lookup)
	lookup.CommandIDs = []string{"same", "same"}
	if _, err := Encode(&lookup); err == nil {
		t.Fatal("duplicate lookup IDs")
	}
	lookup.CommandIDs = make([]string, MaxLookupIDs+1)
	if _, err := Encode(&lookup); err == nil {
		t.Fatal("unbounded lookup")
	}
	var page SnapshotPage
	_ = json.Unmarshal(fixture(t, "snapshot.page.users"), &page)
	item := page.Items[0]
	page.Items = make([]json.RawMessage, MaxPageItems+1)
	for i := range page.Items {
		page.Items[i] = item
	}
	if _, err := Encode(&page); err == nil {
		t.Fatal("unbounded page items")
	}
	page.Items = []json.RawMessage{json.RawMessage(strings.Replace(string(item), `"Alice"`, `"`+strings.Repeat("a", MaxPageBytes)+`"`, 1))}
	if _, err := Encode(&page); err == nil {
		t.Fatal("unbounded page bytes")
	}
	var result LookupResult
	_ = json.Unmarshal(fixture(t, "lookup.result"), &result)
	result.Results[0].Result.ConnectionID = "old-connection"
	if _, err := Encode(&result); err == nil {
		t.Fatal("mismatched lookup connection")
	}
}
func FuzzDecode(f *testing.F) {
	for _, name := range []string{"hello", "command.play", "snapshot.page.workloads", "lookup.result"} {
		data, _ := os.ReadFile("testdata/" + name + ".json")
		f.Add(data)
	}
	f.Fuzz(func(t *testing.T, data []byte) {
		message, err := Decode(data)
		if err != nil {
			return
		}
		encoded, err := Encode(message)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := Decode(encoded); err != nil {
			t.Fatal(err)
		}
	})
}

func TestUnknownCaseAliasesAreIgnored(t *testing.T) {
	data := string(fixture(t, "update"))
	data = strings.Replace(data, `"ready": false`, `"ready": false, "Ready": true`, 1)
	message, err := Decode([]byte(data))
	if err != nil {
		t.Fatal(err)
	}
	if message.(*Update).Inventory.Ready {
		t.Fatal("unknown case alias overwrote exact field")
	}
	page := string(fixture(t, "snapshot.page.workloads"))
	page = strings.Replace(page, `"state": "running"`, `"state": "running", "State": "failed"`, 1)
	message, err = Decode([]byte(page))
	if err != nil {
		t.Fatal(err)
	}
	// Page raw items must also ignore unknown aliases when consumers unmarshal.
	var workload Workload
	if err := json.Unmarshal(message.(*SnapshotPage).Items[0], &workload); err != nil {
		t.Fatal(err)
	}
	if workload.State != "running" {
		t.Fatal("page item retained an alias that overwrites known fields")
	}
}
func TestEmptyUpsertsRoundTrip(t *testing.T) {
	data := []byte(`{"type":"update","connectionId":"connection","sequence":1,"observedAt":"2026-12-14T09:00:00Z","users":[]}`)
	message, err := Decode(data)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Encode(message); err != nil {
		t.Fatal(err)
	}
}
func TestDisplayAdmissionPolicyIsNotEnvelopeValidation(t *testing.T) {
	data := bytes.Replace(fixture(t, "command.play"), []byte(`"fps": 45`), []byte(`"fps": 0`), 1)
	if _, err := Decode(data); err != nil {
		t.Fatalf("valid envelope must reach durable invalidDisplay admission: %v", err)
	}
}

func TestAuthorityHandshakeRejectsWorkerAndLegacyForms(t *testing.T) {
	for _, data := range []string{
		`{"type":"hello","nodeId":"node","stateId":"state","bootId":"boot","agentVersion":"test","mode":"standalone"}`,
		`{"type":"hello","authorityId":"node","stateId":"state","bootId":"boot","agentVersion":"test","kind":"worker"}`,
		`{"type":"hello","authorityId":"node","stateId":"state","bootId":"boot","agentVersion":"test","kind":""}`,
	} {
		if _, err := Decode([]byte(data)); err == nil {
			t.Fatalf("unsupported authority hello accepted: %s", data)
		}
	}
	if Endpoint != "/api/v1/authority/connect" || Subprotocol != "kumori.authority.v1" {
		t.Fatal("management interface is not authority-scoped")
	}
}

func TestOptionalCoverReferenceValidation(t *testing.T) {
	for _, id := range []string{"", strings.Repeat("a", 64), "https://repository/private.png", strings.Repeat("A", 64), "short"} {
		var page map[string]any
		if err := json.Unmarshal(fixture(t, "snapshot.page.catalog"), &page); err != nil {
			t.Fatal(err)
		}
		page["items"].([]any)[0].(map[string]any)["coverId"] = id
		encoded, _ := json.Marshal(page)
		_, err := Decode(encoded)
		if (err == nil) != (id == "" || id == strings.Repeat("a", 64)) {
			t.Fatalf("cover reference %q validation: %v", id, err)
		}
	}
}

func TestLocalAgentURLValidation(t *testing.T) {
	for _, value := range []string{"http://127.0.0.1:1234", "http://[::1]:1234/"} {
		if !ValidLocalAgentURL(value) {
			t.Fatal("valid loopback endpoint rejected", value)
		}
	}
	for _, value := range []string{"http://192.168.0.2:1234", "http://localhost:1234", "http://user:secret@127.0.0.1:1234", "http://127.0.0.1:1234/?token=secret", "javascript:alert(1)", "http://127.0.0.1:1234/path", "http://127.0.0.1:70000"} {
		if ValidLocalAgentURL(value) {
			t.Fatal("unsafe endpoint accepted", value)
		}
	}
}
