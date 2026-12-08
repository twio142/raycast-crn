// crn: EventKit and share helper for the Calendar, Reminders & Notes extension.
//
// Usage:
//   crn events <fromISO> <toISO>      occurrences in the range
//   crn formats                       the user's date/time patterns and localised names
//   crn calendars                     event calendars: id, title, color
//   crn lists                         reminder lists: id, title, color
//   crn complete <id>                 mark a reminder complete (id = calendarItemIdentifier)
//   crn delete <id>                   delete a reminder
//   crn share <notes|reminders> <items…>
//                                     show Apple's "Add to Notes" / "Add to Reminders" window
//
// One process per call. JSON on stdout; errors as {"error": "<code>", "message": "…"} with exit 1.
// EventKit subcommands wait for the access request to finish before doing anything.
//
// Build: swiftc -O -swift-version 5 -module-cache-path .swift-cache swift/crn.swift -o assets/crn

import AppKit
import EventKit
import Foundation

extension Collection {
  subscript(safe i: Index) -> Element? {
    return indices.contains(i) ? self[i] : nil
  }
}

// MARK: - Output

func printJSON(_ object: Any) {
  guard
    let data = try? JSONSerialization.data(withJSONObject: object, options: [.withoutEscapingSlashes]),
    let text = String(data: data, encoding: .utf8)
  else {
    print(#"{"error":"failed","message":"Could not encode output"}"#)
    exit(1)
  }
  print(text)
}

func fail(_ code: String, _ message: String) -> Never {
  printJSON(["error": code, "message": message])
  exit(1)
}

func hex(_ color: CGColor?) -> String {
  guard let color = color, let ns = NSColor(cgColor: color)?.usingColorSpace(.sRGB) else {
    return "#8E8E93"
  }
  let r = Int((ns.redComponent * 255).rounded())
  let g = Int((ns.greenComponent * 255).rounded())
  let b = Int((ns.blueComponent * 255).rounded())
  return String(format: "#%02X%02X%02X", r, g, b)
}

let isoFormatter: ISO8601DateFormatter = {
  let f = ISO8601DateFormatter()
  f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
  return f
}()

let isoFormatterPlain = ISO8601DateFormatter()

func parseDate(_ text: String?) -> Date? {
  guard let text = text else { return nil }
  return isoFormatter.date(from: text) ?? isoFormatterPlain.date(from: text)
}

func iso(_ date: Date) -> String {
  return isoFormatter.string(from: date)
}

// MARK: - Access

/// Requests access and waits for the answer (spinning the run loop, so a prompt can be shown).
func requireAccess(_ store: EKEventStore, _ type: EKEntityType) {
  var finished = false
  var granted = false
  var failure: Error?
  let done: (Bool, Error?) -> Void = { ok, error in
    DispatchQueue.main.async {
      granted = ok
      failure = error
      finished = true
    }
  }
  if #available(macOS 14.0, *) {
    if type == .event {
      store.requestFullAccessToEvents(completion: done)
    } else {
      store.requestFullAccessToReminders(completion: done)
    }
  } else {
    store.requestAccess(to: type, completion: done)
  }
  while !finished {
    RunLoop.current.run(mode: .default, before: Date(timeIntervalSinceNow: 0.05))
  }
  if !granted {
    let what = type == .event ? "Calendars" : "Reminders"
    let code = type == .event ? "calendars-denied" : "reminders-denied"
    let detail = failure.map { ": \($0.localizedDescription)" } ?? ""
    fail(code, "Access to \(what) was not granted\(detail)")
  }
}

// MARK: - Subcommands

func events(_ store: EKEventStore, from: Date, to: Date) {
  // EventKit limits a predicate to 4 years; use 1-year chunks.
  let chunk: TimeInterval = 365 * 24 * 3600
  var seen = Set<String>()
  var out: [[String: Any]] = []
  var start = from
  while start < to {
    let end = min(start.addingTimeInterval(chunk), to)
    let predicate = store.predicateForEvents(withStart: start, end: end, calendars: nil)
    for event in store.events(matching: predicate) {
      let id = event.calendarItemIdentifier
      let key = "\(id)|\(event.startDate.timeIntervalSince1970)"
      if seen.contains(key) { continue }
      seen.insert(key)
      out.append([
        "id": id,
        "start": iso(event.startDate),
        "end": iso(event.endDate),
        "allDay": event.isAllDay,
        "title": event.title ?? "",
        "location": event.location ?? "",
        "url": event.url?.absoluteString ?? "",
        "notes": event.notes ?? "",
        "calendar": event.calendar?.title ?? "",
        "color": hex(event.calendar?.cgColor),
        "birthday": event.calendar?.type == .birthday,
      ])
    }
    start = end
  }
  printJSON(out)
}

func calendars(_ store: EKEventStore, _ type: EKEntityType) {
  let out = store.calendars(for: type).map { calendar -> [String: Any] in
    ["id": calendar.calendarIdentifier, "title": calendar.title, "color": hex(calendar.cgColor)]
  }
  printJSON(out)
}

func reminder(_ store: EKEventStore, _ id: String?) -> EKReminder {
  guard let id = id, !id.isEmpty else { fail("usage", "A reminder id is required") }
  guard let item = store.calendarItem(withIdentifier: id) as? EKReminder else {
    fail("not-found", "Reminder not found")
  }
  return item
}

// MARK: - Share

class ShareDelegate: NSObject, NSApplicationDelegate, NSSharingServiceDelegate {
  var items: [Any] = []
  var serviceName = NSSharingService.Name("")

  func applicationDidFinishLaunching(_ notification: Notification) {
    guard let service = NSSharingService(named: serviceName) else {
      fail("failed", "Could not create the sharing service \(serviceName.rawValue)")
    }
    service.delegate = self
    if items.isEmpty { items.append("") }
    service.perform(withItems: items)
  }

  func sharingService(_ sharingService: NSSharingService, didShareItems items: [Any]) {
    printJSON(["ok": true])
    NSApp.terminate(nil)
  }

  func sharingService(
    _ sharingService: NSSharingService, didFailToShareItems items: [Any], error: Error
  ) {
    fail("failed", error.localizedDescription)
  }

  // Cancelling closes the window, which ends the process.
  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
    return true
  }
}

let shareServices: [String: NSSharingService.Name] = [
  "notes": NSSharingService.Name("com.apple.Notes.SharingExtension"),
  "reminders": NSSharingService.Name("com.apple.reminders.sharingextension"),
]

func share(_ kind: String?, _ arguments: [String]) -> Never {
  guard let kind = kind, let name = shareServices[kind] else {
    fail("usage", "Usage: crn share <notes|reminders> <items…>")
  }
  let delegate = ShareDelegate()
  delegate.serviceName = name
  delegate.items = arguments.map { arg -> Any in
    if !arg.isEmpty && FileManager.default.fileExists(atPath: arg) {
      return URL(fileURLWithPath: arg)
    }
    if arg.contains("://"), let url = URL(string: arg) {
      return url
    }
    return arg
  }
  let app = NSApplication.shared
  app.setActivationPolicy(.accessory)
  app.delegate = delegate
  app.run()
  exit(0)
}

// MARK: - Formats

/// The user's date and time patterns (honouring region and 12/24-hour overrides) and the
/// localised names the patterns refer to.
func formats() {
  let locale = Locale.current
  func template(_ t: String) -> String {
    DateFormatter.dateFormat(fromTemplate: t, options: 0, locale: locale) ?? ""
  }
  let time = DateFormatter()
  time.locale = locale
  time.dateStyle = .none
  time.timeStyle = .short
  let full = DateFormatter()
  full.locale = locale
  full.dateStyle = .full
  full.timeStyle = .none
  printJSON([
    "time": time.dateFormat ?? "",
    "weekdayDate": template("EEEEddMM"),
    "date": template("ddMMyyyy"),
    "fullDate": full.dateFormat ?? "",
    "weekdays": time.weekdaySymbols ?? [],
    "shortWeekdays": time.shortWeekdaySymbols ?? [],
    "months": time.monthSymbols ?? [],
    "shortMonths": time.shortMonthSymbols ?? [],
    "am": time.amSymbol ?? "AM",
    "pm": time.pmSymbol ?? "PM",
  ])
}

// MARK: - Main

let args = CommandLine.arguments
let command = args[safe: 1] ?? ""

switch command {
case "events":
  guard let from = parseDate(args[safe: 2]), let to = parseDate(args[safe: 3]), from < to else {
    fail("usage", "Usage: crn events <fromISO> <toISO>")
  }
  let store = EKEventStore()
  requireAccess(store, .event)
  events(store, from: from, to: to)
case "formats":
  formats()
case "calendars":
  let store = EKEventStore()
  requireAccess(store, .event)
  calendars(store, .event)
case "lists":
  let store = EKEventStore()
  requireAccess(store, .reminder)
  calendars(store, .reminder)
case "complete":
  let store = EKEventStore()
  requireAccess(store, .reminder)
  let item = reminder(store, args[safe: 2])
  item.isCompleted = true
  do {
    try store.save(item, commit: true)
  } catch {
    fail("failed", error.localizedDescription)
  }
  printJSON(["ok": true])
case "delete":
  let store = EKEventStore()
  requireAccess(store, .reminder)
  let item = reminder(store, args[safe: 2])
  do {
    try store.remove(item, commit: true)
  } catch {
    fail("failed", error.localizedDescription)
  }
  printJSON(["ok": true])
case "share":
  share(args[safe: 2], Array(args.dropFirst(3)))
default:
  fail("usage", "Usage: crn events|lists|complete|delete|share …")
}
