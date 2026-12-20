package operator

import (
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"
)

func (m tuiModel) section(title string) string {
	return m.palette().heading(title) + "\n" + m.palette().dim(strings.Repeat("─", min(24, m.bodyWidth()))) + "\n"
}
func (m tuiModel) meter(value *float64, width int) string {
	if value == nil {
		return m.palette().dim("[" + strings.Repeat("-", width) + "] unavailable")
	}
	amount := max(0, min(100, *value))
	used := int(math.Round(amount * float64(width) / 100))
	p := m.palette()
	ink := p.accent
	if amount >= 85 {
		ink = p.warning
	}
	if amount >= 95 {
		ink = p.danger
	}
	return "[" + p.ink(ink).Render(strings.Repeat("━", used)) + p.dim(strings.Repeat("─", width-used)) + "] " + fmt.Sprintf("%5.1f%%", amount)
}
func ratio(used, total *uint64) *float64 {
	if used == nil || total == nil || *total == 0 {
		return nil
	}
	value := 100 * float64(*used) / float64(*total)
	return &value
}
func (m tuiModel) metricsStale() bool {
	report := m.snapshot.Report
	return !report.Observed.IsZero() && time.Since(report.Observed) > time.Duration(max(15, 3*report.SampleIntervalSeconds))*time.Second
}
func (m tuiModel) overviewContent() string {
	p := m.palette()
	report := m.snapshot.Report
	problems := 0
	if !m.snapshot.Inventory.Ready {
		problems++
	}
	for _, check := range report.Checks {
		if !check.Ready {
			problems++
		}
	}
	health := p.ink(p.good).Render("READY")
	if report.Observed.IsZero() {
		health = p.ink(p.warning).Render("CHECKING  ·  waiting for resource measurements")
	}
	if problems > 0 {
		health = p.ink(p.warning).Render(fmt.Sprintf("ATTENTION  ·  %d readiness issues", problems))
	}
	if m.metricsStale() {
		health += p.ink(p.warning).Render("  ·  stale metrics")
	}
	if !m.connected {
		health = p.ink(p.danger).Render("DISCONNECTED  ·  showing the last snapshot")
	}
	body := health + "\n\n" + m.section("Resources")
	barWidth := 14
	if m.bodyWidth() < 70 {
		barWidth = 10
	}
	cores := "waiting for sample"
	if report.CPUCores > 0 {
		cores = fmt.Sprintf("%d logical CPUs", report.CPUCores)
	}
	body += fmt.Sprintf("CPU      %-26s %s\n", cores, m.meter(report.CPUPercent, barWidth))
	var used *uint64
	if report.MemoryTotal != nil && report.MemoryAvailable != nil && *report.MemoryTotal >= *report.MemoryAvailable {
		value := *report.MemoryTotal - *report.MemoryAvailable
		used = &value
	}
	body += fmt.Sprintf("Memory   %-26s %s\n", bytesValue(used)+" / "+bytesValue(report.MemoryTotal), m.meter(ratio(used, report.MemoryTotal), barWidth))
	disk := report.PlayerDisk
	diskValue := "unavailable"
	var diskPercent *float64
	if disk.Error == "" && disk.Total > 0 && disk.Available <= disk.Total {
		value := disk.Total - disk.Available
		diskPercent = ratio(&value, &disk.Total)
		diskValue = fmt.Sprintf("%.1f / %.1f GiB free", float64(disk.Available)/(1<<30), float64(disk.Total)/(1<<30))
	}
	body += fmt.Sprintf("Storage  %-26s %s\n", diskValue, m.meter(diskPercent, barWidth))
	body += p.dim("         Memory: used / total. Storage: free / total.") + "\n"
	if len(report.GPUs) > 0 {
		body += "\n" + m.section("Graphics")
	}
	for _, gpu := range report.GPUs {
		name := gpu.Name
		if name == "" || name == gpu.PCI {
			name = gpu.Vendor + "  " + gpu.PCI
		}
		body += fmt.Sprintf("%-35s %s\n", fitTerminal(Clean(name), 35), m.meter(gpu.Utilization, barWidth))
		body += p.dim("VRAM     ") + bytesValue(gpu.MemoryUsed) + " / " + bytesValue(gpu.MemoryTotal) + p.dim(" used") + "\n"
		if gpu.Error != "" {
			body += p.ink(p.warning).Render(Clean(gpu.Error)) + "\n"
		}
	}
	body += "\n" + m.section("Node health")
	body += "State ID   " + Clean(m.snapshot.StateID) + "\n"
	body += "Front desk " + Clean(m.snapshot.Upstream.State) + "\n"
	if m.snapshot.Upstream.Reason != "" {
		body += Clean(m.snapshot.Upstream.Reason) + "\n"
	}
	if m.snapshot.Upstream.RetryAt != nil {
		body += "Retry at   " + m.snapshot.Upstream.RetryAt.Local().Format(time.RFC3339) + "\n"
	}
	if !m.snapshot.Inventory.Ready {
		body += p.ink(p.warning).Render("Inventory  "+Clean(m.snapshot.Inventory.Reason)) + "\n"
	} else {
		body += p.ink(p.good).Render("Inventory  ready") + "\n"
	}
	keys := []string{}
	for key := range report.Checks {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		check := report.Checks[key]
		status := p.ink(p.good).Render("ready")
		if !check.Ready {
			status = p.ink(p.warning).Render(Clean(check.Reason))
		}
		body += fmt.Sprintf("%-11s %s\n", Clean(key), status)
	}
	if report.Observed.IsZero() {
		body += p.dim("Waiting for the first resource sample.") + "\n"
	} else if m.metricsStale() {
		body += p.ink(p.warning).Render("Resource measurements are stale.") + "\n"
	}
	for _, problem := range []string{report.CPUError, report.MemoryError, disk.Error, m.snapshot.CatalogError} {
		if problem != "" {
			body += p.ink(p.warning).Render(Clean(problem)) + "\n"
		}
	}
	body += "Docker storage: " + diskText(report.DockerDisk) + "\n"
	counts := map[string]int{}
	for _, w := range m.snapshot.Workloads {
		counts[w.State]++
	}
	body += "\n" + m.section("Workloads") + fmt.Sprintf("%d running   %d preparing   %d starting   %d stopping   %d completed", counts["running"], counts["preparing"], counts["starting"], counts["stopping"], counts["stopped"]+counts["failed"])
	return body
}
func (m tuiModel) masterDetail(list, detail string) string {
	if detail == "" {
		return list
	}
	if m.bodyWidth() < 100 {
		return list + "\n" + m.palette().dim(strings.Repeat("─", min(32, m.bodyWidth()))) + "\n" + detail
	}
	leftWidth := max(36, m.bodyWidth()/2)
	rightWidth := m.bodyWidth() - leftWidth - 3
	left := lipgloss.NewStyle().Width(leftWidth).Render(list)
	right := lipgloss.NewStyle().Width(rightWidth).Render(detail)
	leftLines, rightLines := strings.Split(left, "\n"), strings.Split(right, "\n")
	offset := 0
	for row, line := range leftLines {
		if strings.HasPrefix(ansi.Strip(line), "> ") {
			offset = max(0, row-2)
			break
		}
	}
	lines := []string{}
	for i := 0; i < max(len(leftLines), len(rightLines)+offset); i++ {
		a, b := "", ""
		if i < len(leftLines) {
			a = leftLines[i]
		}
		if i >= offset && i-offset < len(rightLines) {
			b = rightLines[i-offset]
		}
		lines = append(lines, padTerminal(a, leftWidth)+m.palette().dim(" │ ")+b)
	}
	return strings.Join(lines, "\n")
}
func (m tuiModel) workloadsContent() string {
	waiting := ""
	if m.awaitingWorkloadID != "" {
		waiting = m.section("Launch accepted") + "Waiting for workload " + Clean(m.awaitingWorkloadID) + " in the daemon snapshot.\n\n"
	}
	if len(m.snapshot.Workloads) == 0 {
		if waiting != "" {
			return waiting
		}
		return m.section("No game sessions") + "Launch a game from Catalog to create the first workload.\n\n" + m.palette().dim("3 Catalog  →  Enter launch")
	}
	list := m.section("Workloads")
	detail := ""
	for _, w := range m.snapshot.Workloads {
		marker := "  "
		if w.ID == m.selected[1] {
			marker = "> "
			detail = m.section("Selected workload") + WorkloadText(w)
		}
		list += fmt.Sprintf("%s%s / %s (%s)  [%s]\n", marker, Clean(w.UserID), Clean(w.Entry.Definition.Name), Clean(w.Entry.Definition.Version), w.State)
	}
	return waiting + m.masterDetail(list, detail)
}
func (m tuiModel) catalogContent() string {
	label := "Choose a player with u"
	if user, ok := m.user(m.lastUser); ok && !user.Archived {
		label = userLabel(user) + "  (u to change)"
	}
	header := m.palette().heading("User: ") + label + "\n"
	if m.mode == "search" {
		header += "Search: [ " + m.input.View() + " ]\n\n"
	} else {
		query := Clean(m.query)
		if query == "" {
			query = "all games"
		}
		header += m.palette().dim("Filter: "+query+"  (/ to search)") + "\n\n"
	}
	if m.catalogError != "" {
		header += "Catalog unavailable: " + Clean(m.catalogError) + "\nCached entries cannot be launched until refreshed.\n\n"
	}
	entries := m.filtered()
	if len(entries) == 0 {
		return header + "No matching catalog entries.\n\n" + m.palette().dim("Publish/activate software in the repository, or clear the filter.")
	}
	list := m.section("Games")
	detail := ""
	for _, entry := range entries {
		d := entry.Definition
		marker := "  "
		if d.ID == m.selected[2] {
			marker = "> "
			detail = m.section("Selected game") + Clean(d.Name) + "\n\n" + fmt.Sprintf("ID: %s\nVersion: %s\nDisplay: %dx%d @ %d FPS\n", Clean(d.ID), Clean(d.Version), d.Launch.Width, d.Launch.Height, d.Launch.FPS)
			if d.Description != "" {
				detail += "\n" + Clean(d.Description) + "\n"
			}
			detail += "\n" + m.palette().dim("Enter: launch   u: choose player")
		}
		list += fmt.Sprintf("%s%s  %s  [%s]\n", marker, Clean(d.Name), Clean(d.Version), Clean(d.ID))
	}
	return header + m.masterDetail(list, detail)
}
func (m tuiModel) usersContent() string {
	if len(m.snapshot.Users) == 0 {
		return m.section("No local users") + "Create a stable user ID to keep that player's saves together.\n\n" + m.palette().heading("n: create your first user")
	}
	list := m.section("User IDs")
	detail := ""
	for _, user := range m.snapshot.Users {
		marker := "  "
		if user.ID == m.selected[3] {
			marker = "> "
			detail = m.section("Selected user") + fmt.Sprintf("User ID: %s\nDisplay name: %s\nActive workloads: %d\n", Clean(user.ID), Clean(user.DisplayName), m.activeWorkloads(user.ID)) + "\n" + m.palette().dim("IDs own saves and cannot be renamed.\nArchiving preserves all save volumes.")
		}
		status := "active"
		if user.Archived {
			status = "archived"
		}
		list += fmt.Sprintf("%s%s  (%s)\n", marker, userLabel(user), status)
	}
	return m.masterDetail(list, detail)
}
