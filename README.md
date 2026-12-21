# Relay

Run `npm start` with Python 3 and npm available, then open [the workbench](http://127.0.0.1:8765/). The server listens on all interfaces at `0.0.0.0:8765`. No dependency install or build is required. The board draws with WebGL2, so use a current browser with hardware acceleration on; without WebGL2 the page shows an error instead of the workbench. Run `npm test` with Node 22 or later to exercise the course and benchmark the executor. The game outline is in [GAME.md](GAME.md).

## Course map

Open **Levels** to see the challenges. Each connection points from an earlier build to one that can use it. A level is complete once any of its solutions has passed, and a challenge becomes Ready when all its suggested predecessors are complete. You can open any challenge at any time. Drag the map to pan, scroll to zoom and click a level to see its examples, prerequisites, solutions and personal bests. Double-click to open it. The header dropdown switches levels directly.

A level can have any number of solutions, managed on the levels screen: **+ New** starts one, **Copy** duplicates one, **Delete** removes one and the name field renames it. **Open** takes it to the workbench, where your edits save as you go. Each time a solution passes its tests, a read-only copy of it is kept under **Passing copies** with its stats: the bounding-box area, the delay (the longest chain of gates, ignoring wire length; in clocked designs, between delays) and the gate count, plus clock cycles in program levels. **Open read-only** shows a copy in the workbench; your first edit makes it a new solution and leaves the copy as it was. Personal bests are the best of each stat across all copies.

The course opens each basic part where it is first needed: wires alone at OR, NOT at NOT, the Diode at TAP, the Delay at DELAY, the Lamp at BAR, and Low and High at COUNT. A level offers the parts it opens and those of every level it builds on, and the sandbox offers them all. Click a Low part to make it High, and back. Besides those, the workbench sidebar offers only the chips you put there. To add one, drag a passing copy or a solution from the right of the levels screen to **Workbench parts** on the left. Each one is a frozen copy, so later edits never change it or the chips already placed. A solution that has not passed as it is now goes in marked ⚠ untested, with a warning. You can add several solutions from the same level, and **Remove** takes one out of the sidebar.

**Sandbox**, at the end of the level map, is for building any component you like. Name its inputs and outputs in the objective panel and choose **Apply pins**; new pins appear at the first free tile of their column, and undo reverses a change. The sandbox has no tests, so its designs go into the parts sidebar marked untested, with no warning, under the solution's name. Like every chip, a design with no Delay parts and at most ten inputs runs as a lookup table wherever it is placed.

## Playing

Press W for the Wire tool and draw from the tile above B up to the wire between A and Y. A dot marks the junction, which combines signals with OR. Blue means 1.

**Connections work by touch.** Every side of a part is an input, an output or blank. Switches, Low and High output on every side. Level outputs and lamps take input on every side. NOT, Diode and Delay take input on the back and output on the front. A chip is a solid rectangle. Its terminals connect only on the sides that face out of that rectangle, so put a design's ports on its edges. Finishing a level or saving a chip warns about any port left inside. An output touching an input connects, with no wire needed. **Wires connect only through their arms.** Every wire tile has at least two arms, so there are no lone dots or dead ends. An arm into another wire joins it, and that wire has the matching arm back. An arm into an input or output side connects to it. A wire that only runs past a part, or past another wire, does not connect to it, so wires can lie side by side or right against a part's pins without joining. An arm into empty space is an open end, drawn with a knob; an arm into a blank side is a fault, drawn in red, and connects to nothing. Wires never run under parts. Saves from before this rule are not loaded.

**Joined wires carry the OR of everything driving them, in every direction.** A Diode is a one-way joint: it passes its back to its front unchanged, and whatever is joined at its front never flows back. Use it to feed one signal into a shared wire while keeping a separate copy of it elsewhere. The One-way signals level, right after the first one, introduces it.

**Crossing wires** is a single stroke. Drag straight through an existing wire to make an insulated bridge. Stop on a wire to join it. In Wire, click a bridge or a four-way junction to switch between them. Hover over a bridge to inspect both signals. Erasing along one lane leaves the other connected.

Drag a component from the sidebar onto the board to place one. If it does not fit, nothing is placed. Click a component instead to keep it on the cursor and place copies until you press Escape or choose another tool. NOT, Diode and Delay take input on the left and drive the right edge. To put one in a wire, leave a gap and place it there, or place it at a wire's end. Press R to turn it. A stroke can start or end at a part but cannot pass through one.

**Select** (V) moves and selects. Drag a part to move it, or click an input to toggle it. Click a wire to select it, then drag it to move it. Box-select on empty space and use Shift to extend or reduce the selection. Dragging a single part does not leave it selected.

**Wire** (W) draws wires, and Esc returns to Select. Press 1–9 or use the bar above the board to set how many wires a stroke draws, and Shift+1–9 to set their spacing: 1 puts them on neighbouring tiles, 2 leaves a tile between each. The brush under the pointer shows exactly where the wires will start, centred on the pointer; when its middle falls between two tiles it sits on the nearest tile edge. It never snaps to wires. R turns the brush to its next angle and Shift+R back: upright |, the diagonal /, flat -, and the diagonal \. With spacing above 1 each diagonal comes three ways, steep, 45° and shallow, because how far apart its tiles sit along the drag matters: eight angles in all. Only R changes the angle; strokes leave it as it is. Each lane starts on its brush tile and runs straight the way you drag further. The lanes end on a second brush centred on the pointer, at the angle the stroke started at, so a diagonal brush draws lanes of equal length. While dragging, R and Shift+R turn that end brush, through the same angles: a straight end lines all the lanes up level with the pointer, and a diagonal one staggers them. The brush itself keeps its angle. A straight brush dragged along its own line turns to lie across the drag, so from empty space a straight brush draws any of the four ways. A diagonal brush never turns: a drag that would send some of its lanes backward is refused with "Drag past the end of the brush". Click without dragging to put the brush itself down: one straight wire tile on each brush tile, lying across the brush, a 1×1 wire or a 1×5 row. The brush under the pointer shows that way even for a single wire. Each tile's arms join whatever input, output or wire they point into. A stroke's lanes reach one tile on past their ends into a wire, input or output, so a lane drawn up to a pin goes into it. A lane ending beside nothing has an open end, unless a wire's open end points into its last tile: then it bends into that wire with no stub left over. An open end pointing at the side of a wire joins it, making a T; drag on from an open end to carry the wire on. Wires running side by side stay separate; they join only where one's arm goes into another. Erasing a wire leaves the wires that ran into it with open ends.

A plain drag moves a part freely: it leaves its wires in place and may connect to or cut from whatever it lands next to. The part disappears from where it started, so only the copy under the pointer shows. Hold Shift at any point during the drag to keep its connections instead, and let go of Shift to return to a free move. A bar at the bottom of the board shows the keys for the drag in progress. With Shift held, a part or a whole selection with wires attached keeps them. A selection can mix parts and wire tiles: the selected wires move with it, and the wires leading to it stretch. The move locks to one axis. Wires along that axis grow behind the part and shrink in front of it. A wire leaving the side slides its straight run up to the first bend, and the arm past the bend grows or shrinks. Two parts connected by touch act as if joined by a wire with no length: moving one away leaves a wire tile in the gap, straight or bent, and moving back removes it. The drag stops where something blocks the way, and the status bar says why. A spot where the part would connect to or cut from something else is drawn in red and cannot be dropped on, but you can keep dragging past it. Shift-click a part without dragging to add it to the selection or remove it. The status bar shows the coordinates of the tile under the pointer and the corners of the selection, in the same coordinates as a downloaded level file.

**Splits and turns.** In Wire, brush tiles that land on wires are marked with a blue dot. A lane that starts on the end of a wire carries it on or turns it; a lane that starts in the middle of a wire branches off it; a lane that starts in empty space is a new wire. Each lane crosses the wires it passes on bridges. Turn the brush diagonal and lay it across a bundle to take its wires off in order: the leftmost new wire joins the topmost wire, the next joins the one below it, and so on. Top to bottom and left to right always mean the same order, so a bundle keeps its order through every split and turn. With spacing, a shallow or steep diagonal takes neighbouring wires off into lanes spread apart, so sixteen wires taken off a sixteen-wire bundle two apart leave one wire per two columns. Lay the diagonal across the middle of a bundle to split it, so the old wires carry on too. Lay it across the end to turn it: each wire's dead end under the brush past its join is dropped. Which way nests depends on the diagonal: from the end of a bundle running right, \ turns up with no bridges and / turns down with no bridges, and turning the other way crosses the wires on bridges, reversing their order. A row of bridges side by side is drawn as one long bridge. Drag along the wires instead of across to carry them on. A lane ending on a straight wire running across it joins it with a T, and a turned stroke may end head-on on the ends of wires facing it. A stroke may join other wires only at its lanes' ends, or by running along a wire in its way. If a lane would start on a bridge, end on a corner, junction or bridge, pass the end, corner or junction of another wire, point an open end into the middle of a lane, or reach the same wire as another lane, the stroke is refused. A refused stroke always shows: its lanes are drawn as if it went ahead, and only the tiles at fault are boxed in red. 

**Erasing.** In Wire a right-drag erases along the lanes a stroke would draw from the same brush, at the same angle and end angle, and R and Shift+R turn its end while you drag. Every tile of a lane with an arm along the lane goes, and a bridge loses only its channel along the lane, so wires crossing the lanes are left whole. A wire beside an erased tile keeps an open end, or loses that arm if it has more than two. So erasing with the same drag that drew a wire takes it away and leaves what it joined as it was, and to take one leg off a T, stop on the tile before the junction: the junction loses that arm and becomes straight or a corner. While you drag, the board shows the result: every tile the erase covers is boxed in red, empty or not, as is any tile beside it that loses an arm; each lane is drawn as a red line through its squares, and other arms that go are drawn in red too. A right-click without dragging erases the tiles under the brush. In Wire a right-click never opens the menu.

In Wire, right-drag over wires to erase them. The layer filter isolates components or wires. Dragging or deleting a part leaves the wires that faced it in place. Erasing a wire leaves the part in place. Box-select the wire tiles too if you want to move them together. Saved chips keep their physical cells, including nested chips. A placed chip takes up its whole rectangle, and its empty corners still belong to it: nothing can be placed there, and grabbing one moves the chip. Connect to the violet terminals on its edges. A placed chip shows its internals faintly under a veil. Its name sits in the middle, and its terminals and anything you build around it draw above the veil.

| Control | Action |
| --- | --- |
| V | Select |
| Tab | Find a component |
| R | Rotate |
| W | Wire tool · Esc returns to Select |
| 1–9 | In Wire, how many wires a stroke draws |
| Shift 1–9 | In Wire, how far apart its wires are |
| R, Shift+R | In Wire, turn the brush to its next or previous angle; while dragging, turn the angle the stroke ends at |
| 1–9 | Place a starred component (in Select) |
| X / Y | Mirror across either axis |
| I | Pick a component from the board |
| A | Repeat the selection |
| Alt-drag | Duplicate with an offset |
| Arrow keys | Move a selection one tile |
| Shift | Repeat a placement |
| Ctrl C / Ctrl V / Ctrl D | Copy, paste or repeat a duplication |
| Ctrl A / Delete | Select all or remove the selection |
| Ctrl Z / Ctrl Shift Z | Undo or redo, returning to the tool the edit was made with |
| Esc | Cancel the current gesture |
| H, Space-drag or middle-drag | Pan |
| Scroll | Zoom around the pointer |
| F / Shift F | Fit the board or selection |
| Space / . | Play or pause, single step |
| T / Ctrl Enter | Toggle the timeline or run tests |
| Z | Draw a lamp area |
| Right-drag, right-click | In Wire, erase along the brush's lanes, or the tiles under it |
| Right-click | Outside Wire, open local actions and add probes |
| Delete | Remove the selection, or the part under the pointer |

Settings provides dark and light themes, a minimap toggle and keyboard bindings. Game controls take priority during playback. In a software challenge, letters enter mnemonics and Ctrl+T opens the timeline.

The bottom bar controls the simulation speed. Step advances every delay simultaneously. Shift-click Step for 1,000 ticks. A design saves the state of its delays, and edits keep it. Reset turns every delay off. A level's tests start from the saved state, so after trying a clocked design by hand, press Reset before Test. A placed chip starts from the state its own design saved, so a chip can carry stored data with it.

Run tests to keep a passing copy of the solution. Each placement of a chip keeps the copy it was placed from. Double-click a chip to inspect it, pin its live signals or use the breadcrumb to return. Switch between binary, hexadecimal, signed and unsigned values in the inspector.

## Wiring multiple bits

In Wire, press 8 and drag from beside the first pin of a column of eight to draw eight wires at once, each going into its own pin. Draw them up to the first pin of a second column and they connect pin to pin. To change direction, press R to turn the brush diagonal and start a new stroke across the end of the bundle. One undo reverses a whole stroke.

## Building with copies

Drag the blue plus handle on a selection to repeat it in either direction or in two dimensions. Hold Shift to adjust gaps or type a count. For precise control, choose a chip or select a region, then open **Array**. Set rows, columns and gaps. Click **Preview array** and place the whole group in one edit. With no gap, an output on one chip’s boundary connects to a facing input on its neighbor, by the same touch rule as every other part. Moving the parts apart breaks the contact.

For a ripple adder, build **FULL** with A and B on the left, Sum on the right, Cin on top and Cout directly below on the bottom edge. Then stack four copies in ADD4 so each one's Cout touches the next one's Cin, and two ADD4 chips the same way in ADD8.

## Reading test results

Open **Timeline** before building or run tests to jump to the first mismatch. Each column represents a test case, a pre-edge clock sample or an emitted program value. Select a column or use the failure buttons. The grid follows the selected sample immediately, outlining incorrect outputs. Drag the top of the drawer to resize it. Right-click a wire to add a probe. Editing with the timeline open refreshes the tests. Run tests explicitly to save a passing solution. For display levels, expected and actual traces follow the physical lamp positions and show both images at the selected sample.

On clocked levels use **Play** to run continuously. Levels with Key0–6 and Press pins have a **Type** button: while it is on, each key you type goes in as its ASCII code on Key0–6 with Press on for one tick, waiting for the Wait pin if the level has one. With the clock stopped, typing runs the machine until it takes the key. **Printed** shows the characters sent on Char0–6 with Print. Escape stops typing.

## Programming

The computer is built from ordinary parts across several levels: an 8-bit ALU, an instruction decoder, the CPU, 256 bytes of RAM from a tileable 16-byte block, a key latch, and the COMPUTER that joins them. The MACHINE level adds a hex loader in hardware. Its pins are Key0–6, Press and Run in, and Char0–6, Print, Wait and Halt out. While Run is off, the processor is held at address 0 and the loader takes keys: `@` and two hex digits set its address, and each other pair of hex digits writes a byte there and moves on. It prints each key it takes. While Run is on, the computer runs and keys go to it.

The processor has registers A and X, flags C and Z, and 256 bytes of memory shared by code and data. An instruction is two bytes, an opcode then an argument, and takes three ticks. In the opcode, bits 0–3 are the operation, bit 4 (`#`) makes the argument the value itself, and bit 5 (`,X`) adds X to the address. The operation is the first letter of the mnemonic XOR its last, low four bits, XOR 12:

| 0 HLT | 1 LDA | 2 LSR | 3 JZE | 4 ADI | 5 JPC | 6 JMP | 7 OUT |
|---|---|---|---|---|---|---|---|
| **8 LDX** | **9 ADD** | **10 ORI** | **11 EOR** | **12 ANA** | **13 SUB** | **14 STA** | **15 GET** |

ADI adds to X. ADD, SUB, ADI and LSR set C: the carry, for SUB whether A ≥ B, and for LSR the bit shifted out. Every load of A or X sets Z. GET waits, with Wait on, for a key. OUT prints A. HLT stops with Halt on.

Program levels have the MACHINE's pins and no special behaviour: place your machine, type a program into it with the loader, and the program is in the state of its Delay parts, saved with the design. Each test case starts from that saved state, holds Run off for one tick, then turns Run on and types the case's keys, each one while Wait shows, and compares the printed text. The course goes from HELLO and ECHO to HEXBIN, then ASM, where you write an assembler in hex that reads lines like `LDA #41`, `STA 40,X` or `JMP 02` and writes them from address 0. Later levels (COUNTDOWN, FIB, MUL, DIV, PRIMES, REVERSE, SORT) are typed in through it. The reference programs are in `programs/`.

## Building displays

Display levels start with square lamps on the grid. Wire them directly and move them with Select. The default pitch of three leaves two routing tiles between lamps. Pitch 1 places lamps side by side. **Arrange lamps** changes the pitch and moves the level lamps while leaving the wire layer in place. Undo restores the previous layout.

Select a lamp and drag a corner of its rectangle to resize it. Choose **Lamp area** (Z), click a lamp and drag a rectangle that includes its tile. You can also drag directly from a lamp to use it as one corner. The area can cover wires and other components. Press Delete with a lamp chosen to reset it to a single tile. Press Escape to return to Select.

Zoom out or turn on **Display view** to see solid rectangles. Overlapping areas light up whenever any covering lamp is on. For a seven-segment digit, give three lamps horizontal strips and four lamps vertical strips. For a screen, **Arrange lamps** gives each pixel a square matching the pitch and preserves manually drawn areas. Rectangles move, rotate and mirror with their lamps, including inside saved chips.

The verifier reads the actual positions, from left to right and top to bottom. **Use chip lamps** replaces the level lamps with the visible output lamps of your placed chips. For example, line up character cells to supply the terminal. Each row must align, and you can leave extra room between letters.

For debugging, place a **Lamp** from the dock at the end of a wire or beside an output. It takes input on every side and its gold rim distinguishes it from a level lamp. **Display view** fades the circuitry so you can see lamps inside nested chips.

## Finding feedback

A red path traces a combinational cycle, including the affected lanes of bridges and the wiring inside chips. Click **Zoom to loop** to center it. Break the connection or add a Delay if you meant to store a signal. The path updates after each edit.

## Browser saves

The download button in the header saves the current level as a `.relay.json` file. It holds the draft, the input switch settings and every saved chip the draft uses, so the file shows the whole circuit on its own.

The game keeps one save, `relay-save` in the browser's IndexedDB, holding solutions, passing copies, the parts sidebar and settings. Saves of any other format are not loaded.

Every level has a permanent id, and the save names levels only by id, never by their place in the course, so levels can be added, moved, renamed or removed without touching saves. Each passing copy records a signature of what its level asked for: its pins and its expected outputs. A level counts as complete only while one of its copies matches the level as it is now, but a changed level keeps its solutions. A solution opens on the level's current pins: a new pin goes where the level puts it, or on the nearest free tile, and a removed pin goes away, leaving any wire into it with an open end. Solutions and copies of a level taken out of the course stay in the save and are listed under **Retired levels** on the levels screen, where they can be copied to the sandbox. Chips made from them keep working.

## Rendering

The board draws on the GPU. Each kind of tile, such as a wire with a given set of arms, a NOT facing east or a port named A0, is painted once into a sprite texture, at several levels of detail and in each combination of signal values. Every tile on the board is then one instanced quad that picks its sprite, so panning and zooming upload nothing. Signal values live in a small texture with one entry per net, so a simulation step uploads only that texture. A 2D canvas on top draws chip names, the selection, hover marks and drag previews.

A design keeps its wire tiles in 32×32 chunks of bytes. Each tile holds its arms and a bridge flag, and has at least two arms. An arm toward a wire tile must be matched by that tile's arm back; an arm toward a part or empty space is checked when the board is laid out, which marks it as a connection, an open end or a fault. Copying a design shares every chunk, and the first write to a chunk copies only that chunk, so an edit costs the same on a large board as on a small one. A layout stores its tiles in the same chunks. An edit lays out the board again by changing the previous layout: it takes away the tiles, ports and parts that differ, puts back the new ones, and traces again only the nets that touch them. The new layout copies only the chunks it changes and shares the rest, so earlier layouts used for undo and previews stay valid. Laying out from nothing is the same process starting from an empty board. A placed chip is stored once as a rectangle rather than as its tiles. Every placement of the same chip and turn shares one set of tiles, and a tile inside is looked up only when something asks for it. Placing, moving or deleting a chip costs the same however much is inside it.

The GPU keeps instances per chunk and rebuilds only the chunks an edit replaced, and it skips chunks outside the view. Each chip and turn has one mesh, drawn at each placement on screen with its own block of nets. Zoomed far out, each chip is one picture instead. A new kind of tile adds its sprite to the texture on its own, with its smaller copies, rather than uploading the whole texture again. The minimap paints each chunk once, at one pixel per tile, and each chip once as a picture. Circuit stats are counted only while they are open. Dragging a part or placing one from the sidebar checks only the tiles it would land on and lays out the board once, on drop. A dragged chip is checked as a rectangle and drawn only where the screen shows it.

## Execution and checking

The compiler resolves port aliases and schedules operations in dependency order. Delays read from a snapshot before committing writes. The executor uses typed arrays, generated JavaScript blocks and a compact NOT and OR instruction stream for large networks. Only internal numeric slot indices go into generated code.

Combinational levels check every input, or deterministic samples for wide ones such as the 8-bit adders. Pure exhaustive designs with up to ten inputs compile into exact lookup tables or a native inverter operation. Clocked levels compare pre-edge outputs to a reference model over 1,024 deterministic ticks. This is a sampled check. Clocked chips always run the player's implementation. Inspecting a folded chip evaluates the player's original circuit on demand. Circuit stats include nested tiles and the longest dependency chain in the compiled design.

Each level's reference solution is built and checked in `reference.test.mjs`, including the whole machine running HELLO typed in through its loader, and every reference program in `programs/` is run against a model of the machine in `computer.mjs`.

Inter and Lucide assets are bundled with their licenses.

## Reporting problems

Press the record button in the header (the circle) to start recording, show the problem, then press it again. It asks what went wrong and saves a `.relay-recording.json` file with the design you started from, every pointer and key event in tile coordinates, the brush and previews the game showed, and each edit. Attach that file to your report. `node replay.mjs <file>` replays it: it prints the timeline, draws the wire tiles around every edit before and after, and redraws each Wire stroke to check that it gives the same edit.
