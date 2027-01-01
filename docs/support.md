# DoD Lint · Help and support

DoD Lint is a Figma plugin that checks a design system against a Definition of Done: auto layout, tokens, shadows and blurs, states, overlapping variants, touch targets, real content, component properties, slots, documentation, detached instances, broken references, and the contrast of text, icons and borders. It lists each problem on the layer that has it and fixes the ones with a single right answer.

## Getting started

1. Get DoD Lint from [Figma Community](https://www.figma.com/community/plugin/1687960342520583098), open a Figma design file and run **Plugins → DoD Lint**.
2. Choose what to audit: **Selection**, **Page** or **File** (every page).
3. Click **Audit**. To choose which checks run, open **Settings** (the sliders icon): the rules are at the top. Settings are saved in the file, so everyone who opens it with DoD Lint audits with them; only the language is yours alone.
4. Click a finding to select that layer on the canvas.
5. **Fix all** on a check applies every safe fix of that check in one go, and the wrench button on a row, which names the variable or style it uses, fixes just that row. If a finding has several possible fixes, its button says **Choose** and lists them under the row. Each batch is a single undo step, and a notice at the bottom offers **Undo** for a few seconds. It removes the whole batch as long as nothing else has changed in the file since. While DoD Lint has the focus, Figma doesn't receive its shortcuts, so DoD Lint handles Ctrl+Z (Cmd+Z on Mac) itself: it does what the notice offers, or else passes the undo on to Figma. To redo, click the canvas and press Ctrl+Shift+Z (Cmd+Shift+Z on Mac).
6. To see where to start, switch the list from **Rules** to **Impact**; to see what each component is missing, to **Components**. See [By impact](#by-impact) and [Component by component](#component-by-component).
7. **Report** gives you the audit in Markdown, by check and with repeated values on one line, to copy or download.

## The checks

| Check | What it flags |
|---|---|
| Auto layout at every level | Frames and groups with two or more children and no auto layout. Top-level artboards, icons and vector art are skipped. |
| Padding, gap and radius use tokens | Values typed by hand, and values off your spacing and radius scale, which you fix with the nearest step below or above. A radius that already makes a pill is bound to the scale’s largest step, so it stays a pill at any size. If no spacing (or radius) variables are in use at all, a note says how many values were typed by hand instead of flagging every layer. The gap of a container with a single child, and negative gaps that match no variable, aren’t flagged. |
| Text styles and resizing | Text without a text style or typography variables. If exactly one text style in the file has the same values, the fix applies it. If none does, the finding names the closest one, and you can apply any of the four closest. Styles from a library can’t be listed by a plugin, so they aren’t suggested. Also, fixed-size text boxes without truncation. |
| Colors use tokens | Solid fills and strokes with a literal color and no variable or style. If exactly one semantic variable has the same color, and its scope and name fit that use, the fix binds it. If none does, the finding names the closest one, and you can choose from the four closest. The frame of a variant set, which no instance inherits, isn’t checked, and neither are masks or the shapes inside a boolean operation, which aren’t visible. |
| Semantic tokens, not primitives | Fills and strokes bound straight to a variable from a primitive collection. If exactly one semantic variable points to it, and its scope and name fit that use, the fix binds that one. If none does, you can choose from the four closest in color. Palette swatches named after the primitive they show are skipped. |
| Shadows and blurs use styles | Shadows and blurs typed by hand, with no effect style and no variable in any of their fields. If exactly one effect style in the file has the same values, in the same order, the fix applies it; if several do, you choose one. Styles from a library can’t be listed by a plugin, so they aren’t suggested. Noise, texture and glass effects, and effects you can’t see, aren’t checked. |
| Complete states | Sets whose State axis is missing states, combinations that lack a state the rest of the set has (Size=sm with only Default), and interactive components without a State axis. A Disabled=True/False axis counts as having that state. Buttons need Default, Hover, Pressed, Focus and Disabled; fields and selection controls, the same without Pressed. States are recognized in English, Spanish, French, German, Portuguese and Italian, with their synonyms (Enabled = Default, Active = Pressed). |
| Variants don’t overlap | Variants in a set that overlap on the canvas. If one covers half or more of another, they’re stacked and the one below goes unnoticed. |
| Minimum touch target | Interactive components whose shorter side is below the minimum: 24 px by default, the WCAG 2.2 AA one. With a higher minimum, small sizes (Size=sm, xs, compact…) only need 24 px. |
| Real content, not placeholders | Generic default text in components ("Text", "Label", "Button"…) and lorem ipsum anywhere. If it’s the default value of a text property, which each instance changes, it’s listed as info. |
| Exposed properties | Components with text but no text property, or a swappable icon with no instance swap or boolean. |
| Meaningful names | Components, properties and variant values with a generic name ("Component 1", "Property 1", "Variant2"). Layers inside components ("Frame 12", "Group 3") are listed as info, unless they hold nothing but shapes. |
| Slots defined and respected | See [Slots](#slots). |
| Description and documentation | Components without a useful description and, if you turn it on in settings, without a documentation link. Icons don’t count. |
| No detached instances | Frames detached from their component, which no longer get its changes. The component is named if it’s local. If it was deleted, it’s listed as info: there’s nothing to relink. |
| Broken references | Variables, styles and main components that were deleted or no longer resolve, and modes set on layers or pages for collections that no longer exist. On an instance of a component in the same file, only what it overrides: the rest is checked in the component. From a library or a deleted component, the whole instance is checked. |
| Text contrast | WCAG contrast against the effective background, in each text's own mode and, inside components, in every mode its colors depend on (light and dark, roles, brands). A mode set on a frame or the page is respected. If the color is the text's own, you can choose from the closest variables that pass, in the same hue if there are any. |
| Icon and border contrast | Icons, and borders of fields, checkboxes, radios and switches, below 3:1 against what's next to them (WCAG 1.4.11), in the same modes as text. For a border, you can choose from the closest variables that pass, in the same hue if there are any. See [Icons and borders](#icons-and-borders). |

## Icons and borders

WCAG asks for 3:1 on what you need to see to recognize a control or understand a graphic. DoD Lint checks two things:

- **Icons.** Icon instances, small frames with nothing but shapes, and loose vectors with an icon name (`chevron`, `icon/close`). In an icon with several parts, one that stands out is enough.
- **Fields, checkboxes, radios and switches,** recognized by name in six languages. Either the border or the fill has to stand out from what's around the control. The bottom line of a filled field counts, and so does the thumb of a switch.

A component with a transparent background doesn't say what will be behind it. There, a field's border is measured against its own fill, and its icons where its instances are placed.

Disabled states, logos, avatars, illustrations and layers at 0% opacity don't count. Buttons, cards and toggles with text inside aren't asked for a border, because their text already identifies them. Sliders aren't checked. The check can't tell whether an icon carries meaning or only decorates the text next to it: if it's decorative, WCAG exempts it and you can ignore the finding.

## By impact

With thousands of findings, it's hard to tell what to fix first. **Impact**, above the list, puts the problems of every check in a single list, from the ones on the most layers to the ones on the fewest. The number in front is how many layers have it, and the line at the top says how much of the findings the first 10 account for.

- A problem is every case with the same cause: the same value typed by hand, the same deleted variable, components without a description. Open it to see its layers and what's different in each one, like which states are missing.
- The buttons act on all the layers of a problem: the target icon selects them on the canvas (only the ones on one page), the wrench fixes them and the crossed-out eye ignores them.
- If two problems are on the same number of layers, errors come before warnings, and what DoD Lint can fix comes first.
- A problem keeps its place while you fix its layers one by one. The list is sorted again when you change the filters, switch views or update it.
- A plus sign after the number means the check was cut off at 1,000 findings, so there can be more layers.

## Component by component

A Definition of Done applies to each component, so the list can be grouped that way too. **Components**, above the list, shows how many components meet it and, for each one that doesn't, how many of the active rules it meets and which ones are left. Open it to see its findings by rule, fix them or ignore them, or click the target icon to select the component on the canvas.

- A variant set counts as one component.
- Errors and warnings count; info findings and ignored ones don't.
- Rules that don't apply to a component, like slots in one without slots, count as met.
- If a rule failed in a component or was cut off at 1,000 findings before reaching all of it, the list says it wasn't checked. A component the audit didn't finish says so too.
- Text that repeats inside instances is listed once under Rules, but under every component that has it here.
- Findings on screens, or on layers you selected inside a component without selecting the component, are under "Outside components".

**Components** appears when the audit covers at least one whole component. Ignored findings are always listed by rule.

## Slots

- Content placed in an instance's slots is audited like any other layer.
- A slot's default content is checked once, in its component, and not again in every instance.
- In components, DoD Lint flags:
  - slot properties with no layer;
  - slots without auto layout;
  - default content that breaks the slot's own limits;
  - "Only allow preferred instances" with an empty list;
  - slot properties without a description.
- In instances, it flags slots below their minimum (including a required slot left empty), above their maximum, or with content outside the preferred instances, using the limits Figma calculates.
- Fixes are never offered on a slot's default content inside an instance: in Figma, editing one layer of a slot overrides the whole slot, and it stops receiving changes from its component.

## Settings

- **Language:** Automatic (your system language), English or Español.
- **Primitive collections:** detected automatically (hidden from publishing, or named like primitives, and with no aliases) or picked by hand.
- **Thresholds:** minimum control size, required states for buttons and for fields, the names that identify an interactive control, minimum description length, whether to require a documentation link (off by default) and ignored layer prefixes (`_` and `.` by default).
- **Traversal:** include hidden layers, skip locked layers, go inside instances, require auto layout on top-level frames, check spacing and radius only inside components, and snap to the nearest scale step when fixing (off by default, because it changes the measurement).
- **Spacing and radius only inside components** is for library files, where documentation, sketches and sample screens would bury the components' findings. It's off by default: in a product file, the screens are what you want to check. There are two other ways to leave documentation out: start its frames' names with an ignored prefix, or lock them and turn on **Skip locked layers**.

Everything except the language is saved in the file, so everyone who opens it with DoD Lint audits with the same settings.

To use them in another file, press **Copy settings** at the end of the settings, and paste them in the same place in the other file. You see them before they're saved. The language isn't copied, and primitive collections you picked yourself are matched by name.

## FAQ

**Does DoD Lint change my file?**
Only when you click Fix, ignore a finding or save the settings. Audits only read. Ignored findings and settings go into the file's plugin data, which doesn't change any layer.

**How long does an audit take?**
Under 1 ms per layer: the 20,000 layers of the Buttons page in Material 3 take about 16 seconds, and a page with 3,000 layers a few seconds. The first audit in a file can take longer while the variables of its libraries load. You can switch to another window while it runs, and it keeps going. Only that first load of library variables needs the file in view: if they haven't arrived after 15 seconds without progress, the audit goes on without them and says which library is missing. **Cancel** stops it at any point.

**How do I ignore a finding?**
Click the crossed-out eye on its row, left of the fix button. That finding is ignored for anyone who opens the file with DoD Lint, and the other findings on the layer stay in the list. If the value changes, say from padding 16 to 20, it's listed again. Ignored findings don't count, aren't fixed and are listed apart in the report. Click "Ignored" to see them, and the eye to bring one back. Right after ignoring, the notice at the bottom can undo it too. For text inside instances, which is listed once, it ignores that component text in all its instances.

**Where are the info findings?**
The list starts with errors and warnings. Click **Info** to see the rest: notes that don't break the Definition of Done, such as placeholder text that is a property's default value, or an instance detached from a component that was deleted. If only info findings are left, the list says the Definition of Done is met.

**Why doesn't it say the Definition of Done is met if there are no findings?**
Because something wasn't checked: the audit was cancelled, there were no layers to audit, a check failed on some layer, the variables of a library didn't load in time, or it was cut off at 1,000 findings. The message says which. Those 1,000 are counted separately inside components and everywhere else, and ignored findings don't count.

**Why does a row say "18 of 36 variants"?**
The same finding on the same layer in several variants of a set is listed once. Clicking the row selects all those layers, so you can fix them together in Figma; its fix button fixes them all and the eye ignores them all.

**What does the number next to a finding mean?**
How many layers have it. When three or more rows of a rule have the same value, like "Gap 8 is hard-coded", the list shows them as one line, with the most repeated ones first. Open it to see each layer. The buttons on the line act on all of them: the target icon selects them on the canvas (only the ones on one page, because Figma can't select across pages), the wrench fixes them and the crossed-out eye ignores them.

**I fixed something by hand. Do I have to audit again?**
No. When the page or a style changes after an audit, also by someone else, a bar above the results offers **Update the list**: it runs the checks again only on the layers that have findings, and on the ones fixed since the audit in case a fix was undone, and updates their rows in place. Layers you've deleted, hidden or renamed with an ignored prefix leave the list. Changes made by DoD Lint itself (fixing, ignoring, saving settings) don't count. If someone else changes a component's own properties, like its padding or its fill, the bar doesn't show up, because Figma doesn't tell plugins about it: audit again. New problems on layers that had no findings only show up with a new audit. If the settings changed, the bar offers **Audit again** instead, because a different Definition of Done can apply to any layer.

**Which names count as an interactive control?**
Button, Input, Tab, Slider, Checkbox and similar names, in six languages, in singular or plural and also written together: `IconButton` and `TextField` are controls, and `ButtonIcon`, an icon. You can change the list in settings.

**Are the layers inside instances checked?**
Only for what the instance changes in them: fills, strokes, padding, gap, radius, typography and text content overridden on the instance or on any layer inside it, nested instances included. The rest comes from the main component, which is checked where it's defined. The content placed in its slots is checked in full. Turn on "Go inside instances" to check everything.

Contrast is the exception: it depends on where the instance is placed and in which mode, so the text, icons and borders inside every instance are checked where they sit. If the same layer of a component gets the same result in several instances, it's listed once with the count.

**Why aren't the labels on my canvas checked?**
Text placed straight on the page or in a section, outside any frame, titles or annotates what's next to it and isn't part of a design. Colors, text styles, placeholders and contrast skip it; broken references are still checked.

**Are hidden layers checked?**
Hidden layers are skipped, except those a boolean component property or a variable can show: they appear as soon as someone turns them on, so they're checked anyway. Turn on "Include hidden layers" to check everything.

**Are locked layers checked?**
Yes, like any other. To leave some out, like illustrations, references or documentation, lock them in Figma and turn on "Skip locked layers" in settings. Each one is skipped with everything inside it, and the results and the report say how many were skipped. A lock inside a component counts in the component but not in its instances, which are checked as usual.

**Why can't this finding be fixed automatically?**
DoD Lint only fixes on its own what has a single right answer: exactly one variable with that exact value whose scope covers that use (a frame fill, a text fill, a stroke…), exactly one semantic variable pointing to that primitive, exactly one text or effect style with the same values, or a broken reference to remove.

With colors, the variable's name counts too. If your file has colors named for icons, like `color/icon/default`, one named for backgrounds, like `color/bg/inverse`, isn't bound to an icon on its own, even if it's the same color and its scope allows it. A name that doesn't say what the color is for, like `brand/primary`, rules nothing out.

If there are several answers, or the fix would change how the layer looks, the row has a **Choose** button. It lists:

- the variables or styles with the same value;
- for a value off your scale, the nearest step below and the nearest one above;
- for a color, when no semantic variable for that use has it, the four closest ones, each with a swatch of the current color next to the new one, and last, any with the same color that's named for something else;
- for text or a border without enough contrast, the closest ones that pass in every mode it's checked in, each with the color and ratio it would have in the mode that fails. They're of the same hue if any passes: a gray that's too light isn't turned green;
- for text, the four closest styles, with everything each one would change.

Click one to apply it to every layer in the row that can take it. That's a single undo step, like any other fix. If it changes how those layers look, DoD Lint checks them again right away, because a new color can also solve their contrast, or break it. **Fix all** leaves these findings alone.

With no button at all, nothing in the file is close enough, or the problem has to be solved by hand, like a missing state.

**Some fixes were skipped.**
Before applying a fix, DoD Lint checks that the layer and the variable or style are still as they were during the audit. If you edited the layer, applied a style or changed the variable or style since then, that fix is skipped. Click **Update the list**, in the bar above the results, to see where those layers stand now.

**Some text or icons couldn't be evaluated for contrast.**
Anything over an image, a gradient or a mixed color, or with no solid background under it, can't be measured reliably, so it's counted apart. Inside a component, the background has to be the component's own: text and icons in a transparent component are measured where its instances are placed, not against the canvas around it.

**How do I check the dark theme?**
For components you don't need to switch modes: text, icons and borders inside a component are checked in every mode of the collections their colors depend on, and the finding says which mode fails ("Contrast 2.9:1 in Dark…"). Screens and documentation are checked in the mode they have, so a dark screen is checked in dark and a light one in light. Fixes follow the mode too: a color typed by hand on a dark screen is compared with the variables' dark values. A mode you set on a component, a frame or a page is respected.

**Does it work with variables from a library?**
Yes. The color and number variables of the libraries enabled in the file count like the file's own: fixes can bind them, the spacing and radius scale includes them, and primitives a library publishes are recognized. DoD Lint imports them when it opens, in the background, with Figma's team library permission. For a library of 120 variables that takes about four seconds the first time in a file and a second or two after that; an audit started before it's done waits for it, and the panel shows how many it has loaded. Importing doesn't change your file.

Figma's UI kits (Material 3, Simple Design System…) count too when the file uses one of their components, but only for what the file and its libraries don't have of their own: colors, spacing or radius. A stray Material 3 component in a file with its own colors doesn't change anything. The first time in a file, a large kit can take about ten seconds to load.

**Can I use it with the keyboard or a screen reader?**
Everything in the panel can be done with the keyboard. In the results, the up and down arrows go from one finding to the next and select it on the canvas; they also go through the headings, which open with Enter, and through the fixes to choose from, which close with Escape. After you fix or ignore a finding, the focus moves to the next one. To resize the window without dragging, go to its bottom right corner with Tab and use the arrow keys, or press Enter to switch between two sizes. Errors, warnings and info findings have different shapes as well as colors, and screen readers get their names. If something doesn't work with your setup, [open an issue](https://github.com/jm-fuster/dod-lint/issues).

**Is DoD Lint free?**
Yes, all of it: selection, page and whole-file audits, with every check, fixes and the Markdown report.

## Privacy policy

DoD Lint doesn't collect, store or send personal data or file content. It has no network access (declared in its manifest), no analytics and no third-party services. It reads the variables of the libraries enabled in the file, through Figma, to suggest them as fixes; nothing leaves Figma.

It only stores three things:
- your language, in Figma's local plugin storage on your computer;
- the settings (rules, thresholds, primitive collections and traversal), in the file's own plugin data, so everyone who opens the file with DoD Lint audits with the same ones;
- the findings you choose to ignore, also in the file's own plugin data.

Last updated: 2 October 2026.

## Contact

Found a bug or have a question? [Open an issue](https://github.com/jm-fuster/dod-lint/issues) and include what you expected, what happened, the check involved and, if you can, the type of layer. Please don't attach confidential files. Replies usually come within a few working days.
