# Changelog

PDFapp's versions, newest first. The version is shown in the About box (File tab › About, or F1) on the Mac and on the iPad and iPhone. With every change: raise the version (the last number for a fix, the middle one for a new feature or a visible change) in `package.json` and the Xcode project, and add an entry here (see CLAUDE.md).

## 1.9.2 — 13 December 2026
- You can now drag JPEG and PNG images onto PDFapp, as well as PDFs, and they open as PDFs. Until now the drop only accepted PDFs and said so. The start screen now says "Drag and drop PDFs or images here", the Open buttons and the drop overlay mention images, and *Merge PDFs* is now *Merge Files*, with a dialog that says it takes PDFs and images.

## 1.9.1 — 13 December 2026
- *Open* now also takes JPEG and PNG images. An image opens as a one-page PDF that is not saved yet; Save asks where to put it, and the image file itself is never changed.

## 1.9.0 — 13 December 2026
- *Merge PDFs* now also takes JPEG and PNG images. Add them in the same list as PDFs, put everything in the order you want, and save one PDF. Each image becomes one page, on A4 (turned sideways for a wide image), with the whole picture shown and not stretched. This works on the Mac, iPad and iPhone.

## 1.8.0 — 8 December 2026
- The names of the ribbon's groups (File, Output, Navigate and so on) and the column headings in the Recent list are now in sentence case instead of small spaced capitals, and a little larger.

## 1.7.0 — 30 November 2026
- PDFapp now shows comments that someone else wrote in Acrobat or another PDF reader on markup it does not edit itself: replaced and inserted text, strike-outs, underlines, shapes, drawings and stamps. Until now these appeared on the page, but their text could not be read.
- Each comment has a small marker in its own colour beside the markup. Click it (tap on the iPad and iPhone) to see who wrote it and when, what kind of edit it is, the text it strikes out or marks, and the comment itself. Escape or the ✕ closes it. Right-click (long press on the iPad) offers *Show comment* and *Copy comment*.
- Acrobat's "replace text" (a strike-out with a comment on what should go there) appears as one comment that quotes the struck-out text.
- *Copy Notes* and *Save Notes* include these comments, with the author and the text they refer to.
- These comments are read-only: PDFapp cannot change or delete them, and saving leaves them in the file as they were.

## 1.6.0 — 16 November 2026
- The iPad and iPhone app now follows the house style's rules for touch screens, like your other apps. The red tab row is 48 points high, and everything you tap is at least 44 points each way: the tabs, undo and redo, the document tabs and their close buttons, the fields and lists in the ribbon, the menus, the search bar, the outline, the Page Grid's bar and the dialogs' buttons. The colour swatches sit in a 2 × 2 grid on the iPad (one row on the iPhone), spaced so each is easy to hit; small things such as a comment's icon, the Page Grid's circles and the status bar's zoom buttons keep their size but take a tap from a 44-point area round them. The status bar stays thin.
- Text fields use 16-point type, so iOS no longer zooms in when you tap one.
- Nothing changes when a finger rests on a button: hover effects now appear only where there is a mouse or trackpad (on the Mac, as before). A tapped button shows a pressed state instead.
- Selected text and the ring round whatever has the keyboard's focus are in the plum accent.
- The iPhone layout now applies to every screen or window under 700 points wide (it was 600), so an iPad window in Split View gets it sooner. When a ribbon tab is too wide for a narrow iPad window, the ribbon scrolls sideways rather than squeezing its buttons. On the iPhone, the File tab's Recent menu now opens instead of being hidden behind the ribbon, and menus and dialogs taller than the screen (an iPhone on its side) scroll.
- The bar over selected text no longer covers the tab row or the ribbon.
- The Mac app looks and works exactly as before.
- Dialogs and the busy screen now open below the red tab row instead of dimming it, and a tab you reach with the keyboard shows a white ring inside it (plum on the white, open tab), as in the other apps.

## 1.5.6 — 15 November 2026
- Opening PDFapp in Xcode no longer changes the project file. Xcode had no signing team for its Release settings, so it wrote yours into the project, and that one-line change then stopped the commit script (and could block pulling the next update). Release now reads the team from `ios/signing.xcconfig`, as Debug always has, through a new `ios/release.xcconfig`.
- No change to the app itself.

## 1.5.5 — 15 November 2026
- The notification after installing on the iPad and iPhone no longer says PDFapp is "good for another 7 days". That was true when the app was signed with a free Apple ID; with the paid developer team an install lasts a year. The install script now reads the real date from the app it has just built ("signed until 15 November 2027") and says that in its log and its notification.
- When Updater installs the app, the script sends no notification of its own, because Updater already says how the update went. Run by hand (`bash scripts/ipad-renew.sh`), it still notifies you, including when something fails.
- No change to the app itself.

## 1.5.4 — 15 November 2026
- The update and renewal scripts (`scripts/update.sh`, `scripts/ipad-renew.sh`) install the packages with `npm ci`, which uses exactly the versions in `package-lock.json` and never rewrites it. Running them no longer leaves a changed lock file that blocks syncing between Macs. No change to the app itself.

## 1.5.3 — 15 November 2026
- Tidied the dependency lock file (npm's bookkeeping only). No change to the app itself.

## 1.5.2 — 15 November 2026
- Xcode's package cache (`xcshareddata/swiftpm/`) is now ignored by git, so it no longer shows as a pending change. No change to the app itself.

## 1.5.1 — 14 November 2026
- The README clones the app into `~/Apps/PDF reader`, its folder name on the Mac from 14 November 2026.

## 1.5.0 — 13 November 2026
- The weekly renewal renews the iPhone as well as the iPad, and the set-up never picks one of Xcode's simulators as the device to renew.
- Your signing team is kept out of the Xcode project (in `ios/signing.xcconfig`), so updating never fails with "Your local changes would be overwritten"; `npm run update` updates and opens Xcode in one go.
- A trial of a different way of selecting text was withdrawn; selection works as in 1.4.1.

## 1.4.1 — 12 November 2026
- Highlighting no longer freezes on large selections, and text selection behaves as it did before 12 November.
- Clicking Highlight with text selected highlights it.
- iPhone: the Highlight and Copy bar works even when iOS clears the selection as you tap it.

## 1.4.0 — 12 November 2026
- The app runs on the iPhone too, with a layout for the phone.
- A full-screen mode that also hides the iPad's and iPhone's status bar.

## 1.3.0 — 12 November 2026
- The iPad app, with the same features as the Mac app, saving to files anywhere in Files.
- The ribbon fits on narrow screens, such as an iPad held upright.
- The iPad app can be renewed automatically from the Mac.

## 1.2.0 — 12 November 2026
- The app is renamed PDFapp.
- The Page Grid: every page as a thumbnail in the main window, for picking, extracting, rotating and deleting pages.

## 1.1.0 — 12 November 2026
- A Mac version, one app for Apple silicon and Intel Macs, with a new icon.
- Extract Pages saves selected pages as a new PDF; Merge PDFs joins several PDFs into one.
- Copy Notes and Save Notes turn highlights and comments into Markdown notes.
- Zotero: open PDFs from your Zotero library, with highlights, comments and text boxes kept in step with Zotero's annotations.
- The look of benstanley.eu: Jost and the site's colours.

## 1.0.0
- Uri Simonsohn's PDFacil, the Windows app this one is based on, as it was when Ben took it up.
