# Org GTD

A GTD todo tracker for Chrome in the style of Emacs Org mode.

One plain-text `.org` file is the source of truth. The extension reads it, writes it, imports it and exports it. There is no account, no server and no network access. Everything stays in `chrome.storage.local`.

- Toolbar popup for fast capture with org syntax.
- Full-tab app for real work: a folding tree, GTD views, keyboard editing and search.
- Round-trip import and export of your own org files. Unknown lines are kept.
- Light and dark theme that follows the system.

## Install (unpacked)

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked**.
4. Select this folder, the one that contains `manifest.json`.
5. Optional: click the puzzle icon and pin **Org GTD**.

Click the toolbar icon to capture. Click **Open full app** in the popup for the full page. You can also open it from `chrome://extensions` → **Details** → **Extension options**.

The first run creates a small sample file so the views are not empty. Import your own file, or replace the sample by editing it.

## The file

The app stores one document under the `orgdoc` key in `chrome.storage.local`, plus the file name under `orgfilename`.

- **Export** downloads the current text as an `.org` file, named after the imported file or `todo.org`.
- **Import** reads a `.org` file and replaces the current document after a confirmation. Export first if you need a copy.
- Import normalizes CRLF line endings to LF. After that, an untouched document writes back byte for byte.
- Later imports and exports round-trip the whole file: headings, TODO keywords, priorities, tags, planning lines, properties drawers, body text, source blocks and lines the parser does not model.

## Supported org syntax

```org
#+TITLE: My file
#+FILETAGS: :home:

* TODO [#A] Call the plumber :home:phone:
  SCHEDULED: <2026-12-11 Fri>
  DEADLINE: <2026-12-13 Sun>
  :PROPERTIES:
  :ID: plumber-1
  :END:
  Ask about the valve under the sink.
** NEXT Buy a new valve :errand:
*** DONE Turn off the water
    CLOSED: [2026-12-10 Thu 09:30]
```

| Syntax | Support |
| --- | --- |
| Headline levels `*`, `**`, `***` | Full. The tree is built from star levels. |
| Keywords `TODO` `NEXT` `WAITING` `SOMEDAY` `DONE` | Full. `t` cycles them. `SOMEDAY` is an extra keyword for the Someday view. |
| Priority cookie `[#A]` `[#B]` `[#C]` | Full. `A` `B` `C` set it, `0` clears it. |
| Tags `:work:home:` at the end of a heading | Parsed, written, shown and searched. Capture writes them. |
| `SCHEDULED:` and `DEADLINE:` | Parsed, written and used by Today and Agenda. |
| `CLOSED:` | Parsed and shown. Written by `x` (mark done). |
| Planning cookies on the heading line | Read and written back in the same place. |
| Properties drawer `:PROPERTIES:` … `:END:` | Parsed and shown read-only. The raw lines are kept. |
| Body text under a heading | Kept verbatim. Editable in the detail panel. |
| Preamble lines before the first heading | Kept verbatim. |
| Anything else | Kept as body text, line for line. |

Timestamps can be active `<2026-12-11 Fri>` or inactive `[2026-12-11 Fri 09:30]`. Repeaters such as `+1w` are kept as text, not interpreted.

`/` searches heading titles, tags, body text and property values.

## GTD views

| View | Contents |
| --- | --- |
| Inbox | Headings with no TODO keyword. |
| Next actions | `NEXT` headings. |
| Today | Headings scheduled or due today, plus everything overdue. Sorted by date. |
| Waiting | `WAITING` headings. |
| Someday | `SOMEDAY` headings, and headings tagged `:someday:`. |
| Agenda | Headings with a date from today through today + 7 days. |
| Projects | Every heading with at least one unfinished child in its subtree, with open/total counts. |
| Done | `DONE` headings. |
| All headings | The full tree. |

`Hide done` is on by default. It removes DONE headings and their subtrees from All headings and from search. The Done view always shows them.

## Keys

The app page is keyboard driven. A small bubble in the corner shows the main keys; click it, or press `?`, for the full list.

**Move**

| Key | Action |
| --- | --- |
| `j` / `↓` | Next heading |
| `k` / `↑` | Previous heading |
| `g` / `G` | First / last heading |
| `Enter` | Open the heading in the detail panel |
| `q` | Close the detail panel |

**Fold**

| Key | Action |
| --- | --- |
| `Tab` | Fold or unfold the heading |
| `Shift+Tab` | Fold or unfold all |
| `←` / `→` | Fold / unfold |

**Edit**

| Key | Action |
| --- | --- |
| `e` | Edit the heading title in place (Enter saves, Escape cancels) |
| `c` | Add a child heading |
| `a` | Add a heading after this one |
| `r` | Refile under another heading |
| `Backspace` / `Delete` | Delete the heading and its subtree (press twice) |
| `Ctrl+Z` | Undo the last change |

**State and dates**

| Key | Action |
| --- | --- |
| `t` | Cycle TODO → NEXT → WAITING → SOMEDAY → DONE → none |
| `x` | Mark DONE and add a `CLOSED:` timestamp |
| `A` `B` `C` | Set priority `[#A]` `[#B]` `[#C]` |
| `0` | Clear priority |
| `s` | Set the `SCHEDULED:` date (Enter saves, Escape cancels) |
| `d` | Set the `DEADLINE:` date |

**Find and switch**

| Key | Action |
| --- | --- |
| `/` | Focus the search box |
| `H` | Show or hide DONE headings |
| `Esc` | Close a panel or overlay, clear search, cancel a prompt |
| `?` | Help overlay |

In the detail panel, the body editor saves with `Ctrl+Enter` or the **Save body** button. The state, priority, date and action buttons do the same work as the keys.

## Toolbar capture

Click the toolbar icon and type org syntax:

```org
TODO Call the plumber :home:
```

```org
TODO File the receipt
SCHEDULED: <2026-12-12 Sat>
```

- `Enter` saves and closes. `Shift+Enter` adds a line.
- `Escape` cancels.
- Capture adds top-level headings at the end of the file. If the first line has no stars, one star is added. A planning line in the captured text stays attached to its heading.

## Tests

No dependencies. Node 18 or later:

```sh
node --test tests/*.test.js
```

or `npm test`. The tests cover the parser, the writer and the round-trip, plus every view filter, search, hide-done and folding.

To rebuild the icons:

```sh
node tools/make-icons.js
```

## Not supported yet

- **Repeaters and warnings.** `+1w`, `++1m`, `-2d` and `--1d` are preserved but do not create new dates.
- **Times of day.** `SCHEDULED:`/`DEADLINE:` times are kept, but Today and Agenda work on dates only. There is no time grid.
- **Tag editing.** Tags are imported, captured, shown and searched, but the app has no tag editor. Add them in the capture line or in the export.
- **Property editing.** Properties drawers are read-only, as specified.
- **Tag inheritance.** `#+FILETAGS:` and parent tags are kept but do not change the views.
- **Keyword configuration.** The keyword set is fixed to TODO, NEXT, WAITING, SOMEDAY and DONE.
- **Clocking, habits, org links, attachments, babel blocks, block agendas and a separate archive file.** Done headings live in the Done view; there is no `archive.org` writer.
- **More than one file, sync, accounts or a server.** One local file per Chrome profile.
- **Undo across reloads.** Undo history is in memory for the current page.
- **Drag and drop.** Use `r` to refile.
