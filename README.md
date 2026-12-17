# Relay

Run `npm start` with Python 3 and npm available, then open [the workbench](http://127.0.0.1:8765/). The server listens on all interfaces at `0.0.0.0:8765`. No dependency install or build is required. The board draws with WebGL2, so use a current browser with hardware acceleration on; without WebGL2 the page shows an error instead of the workbench. Run `npm test` with Node 22 or later to exercise the course and benchmark the executor. The game outline is in [GAME.md](GAME.md).

## Course map

Open **Levels** to see the 56 challenges. **Buses and taps**, right after the first level, introduces multi-bit wires. Each connection points from an earlier build to one that can use it. A challenge becomes Ready when all its suggested predecessors are complete. You can open any challenge at any time. Drag the map to pan, scroll to zoom and click a level to see its examples, prerequisites, draft and personal bests. Double-click to open it. The header dropdown switches levels directly.

## Playing

Drag from the top edge of B to the wire between A and Y. A dot marks the junction, which combines signals with OR. Blue means 1.

**Connections work by touch.** Every side of a part is an input, an output or blank. Switches, Low and High output on every side. Level outputs and lamps take input on every side. NOT, Diode and Delay take input on the back and output on the front. A chip is a solid rectangle. Its terminals connect only on the sides that face out of that rectangle, so put a design's ports on its edges. Finishing a level or saving a chip warns about any port left inside. An output touching an input connects, with no wire needed. A wire connects where its end faces an input or output side. A wire running past a part, or ending against a blank side, does not connect. Wires never run under parts.

**Joined wires carry the OR of everything driving them, in every direction.** A Diode is a one-way joint: it passes its back to its front unchanged, and whatever is joined at its front never flows back. Use it to feed one signal into a shared wire while keeping a separate copy of it elsewhere. The One-way signals level, right after the first one, introduces it.

**Crossing wires** is a single stroke. Drag straight through an existing wire to make an insulated bridge. Stop on a wire to join it. Click a bridge or a four-way junction to switch between them. Hover over a bridge to inspect both signals. Erasing along one lane leaves the other connected.

Drag a component from the sidebar onto the board to place one. If it does not fit, nothing is placed. Click a component instead to keep it on the cursor and place copies until you press Escape or choose another tool. NOT, Diode and Delay take input on the left and drive the right edge. To put one in a wire, leave a gap and place it there, or place it at a wire's end. Press R to turn it. A stroke can start or end at a part but cannot pass through one.

There is no separate wire tool. Each tile has five parts: a center and four edges. Drag a part's center to move it, or click an input's center to toggle it. Drag an edge with a connection point to start a wire. Those edges are highlighted as you hover. NOT, Diode and Delay only connect on their input and output sides. A chip only connects on its terminal edges. Drag anywhere on an unselected wire to branch from it. Click a wire to select it, then drag its center to move it. Box-select on empty space and use Shift to extend or reduce the selection. Dragging a single part does not leave it selected.

A plain drag moves a part freely: it leaves its wires in place and may connect to or cut from whatever it lands next to. The part disappears from where it started, so only the copy under the pointer shows. Hold Shift at any point during the drag to keep its connections instead, and let go of Shift to return to a free move. A bar at the bottom of the board shows the keys for the drag in progress. With Shift held, a part or a whole selection with wires attached keeps them. A selection can mix parts and wire tiles: the selected wires move with it, and the wires leading to it stretch. The move locks to one axis. Wires along that axis grow behind the part and shrink in front of it. A wire leaving the side slides its straight run up to the first bend, and the arm past the bend grows or shrinks. Two parts connected by touch act as if joined by a wire with no length: moving one away leaves a wire tile in the gap, straight or bent, and moving back removes it. The drag stops where something blocks the way, and the status bar says why. A spot where the part would connect to or cut from something else is drawn in red and cannot be dropped on, but you can keep dragging past it. Shift-click a part without dragging to add it to the selection or remove it. The status bar shows the coordinates of the tile under the pointer and the corners of the selection, in the same coordinates as a downloaded level file.

A wire stroke runs straight along one axis, set by the edge you pressed or by your first movement from a wire. The pointer only sets how far it goes. Press R to turn at the current end and continue along the other axis. Move back along an earlier run, or press Backspace, to remove the turns after it. Bends are only added on request, so strokes stay predictable when you are zoomed out.

Right-drag over wire tiles to erase them. The layer filter isolates components or wires. Dragging or deleting a part leaves the wires that faced it in place. Erasing a wire leaves the part in place. Box-select the wire tiles too if you want to move them together. Saved chips keep their physical cells, including nested chips. A placed chip takes up its whole rectangle, and its empty corners still belong to it: nothing can be placed there, and grabbing one moves the chip. Connect to the violet terminals on its edges. A placed chip shows its internals faintly under a veil. Its name sits in the middle, and its terminals and anything you build around it draw above the veil.

| Control | Action |
| --- | --- |
| V | Select |
| Tab | Find a component |
| R | Rotate, or turn while wiring |
| [ / ] | Shift a tap's bits, while dragging its branch or hovering over it |
| 0–9 / : | Choose a new tap's bits while dragging its branch |
| Backspace | Remove the last turn while wiring |
| 1–9 | Place a starred component |
| X / Y | Mirror across either axis |
| I | Pick a component from the board |
| A | Repeat the selection |
| Alt-drag | Duplicate with an offset |
| Arrow keys | Move a selection one tile |
| Shift | Constrain a wire or repeat a placement |
| Ctrl C / Ctrl V / Ctrl D | Copy, paste or repeat a duplication |
| Ctrl A / Delete | Select all or remove the selection |
| Ctrl Z / Ctrl Shift Z | Undo or redo |
| Esc | Cancel the current gesture |
| H, Space-drag or middle-drag | Pan |
| Scroll | Zoom around the pointer |
| F / Shift F | Fit the board or selection |
| Space / . | Play or pause, single step |
| T / Ctrl Enter | Toggle the timeline or run tests |
| Z | Draw a lamp area |
| Right-drag | Erase wire tiles |
| Right-click | Open local actions and add probes |
| Delete | Remove the selection, or the part under the pointer |

Settings provides dark and light themes, a minimap toggle and keyboard bindings. Game controls take priority during playback. In a software challenge, letters enter mnemonics and Ctrl+T opens the timeline.

The bottom bar controls the simulation speed. Step advances every delay simultaneously. Shift-click Step for 1,000 ticks. Reset clears stored bits. Wiring changes reset simulation time.

Run tests to save a passing design to your component library. Use **+** beside Components to save an intermediate design with the current level’s pin interface. Each placement keeps its original revision. Double-click a chip to inspect it, pin its live signals or use the breadcrumb to return. Switch between binary, hexadecimal, signed and unsigned values in the inspector.

## Wiring multiple bits

A level's numbered pins, such as A0–A3, form one bus port named A. Its tile carries all four bits, with bit 0 first. A wire takes the width of whatever it connects to, so a stroke from A is a 4-bit bus. It is still one tile wide, drawn thicker as the width grows. A bus joins another bus of the same width bit to bit. Wires of different widths that meet are refused, with the widths named.

A **Tap** joins some bits of a bus to a narrower wire. The bus runs through two opposite sides of the tap, and the branch leaves through the side its arrow points to. The label shows the bits it takes: `2` for one bit, `8:15` for a range. The branch's bit 0 is the tap's first bit. A tap is a junction, so signals go both ways. Taps can split a bus into single wires, gather single wires into a bus, or both. A bit with nothing driving it reads 0, and several drivers on one bit combine with OR, as on any wire. Put a Diode on the branch if you need it one-way.

There are three ways to make a tap:

- **Branch from a bus.** Drag out of the side of a straight bus. The first tile becomes a tap that takes the bit after the last one tapped from that bus. While dragging, type a bit, or a range such as `0:7`, or press [ and ] to shift it.
- **Drop one on a bus.** Place a Tap from the sidebar onto a straight wire. It replaces that tile and turns to fit.
- **Fan out.** Right-click a straight bus that runs beside a column of pins and choose **Tap the pins beside this bus**. Every tile with a pin beside it becomes a tap facing that pin, in order along the bus, each taking as many bits as its pin has. Only pins with the same name as the first are tapped, so the A pins of a column of adders are tapped and the B pins beside them are not.

Click a tap to type its bits, or hover over it and press [ and ]. Repeating a selection that contains taps advances each copy's taps by their width.

A chip made from a level with bus ports has bus terminals too, so a 32-bit adder has five terminals rather than 97. Click a bus input to type its value, in decimal, `0x` hex or `0b` binary. A bus port shows its value on the board. Hovering over a bus or tap shows its value as a number.

## Building with copies

Drag the blue plus handle on a selection to repeat it in either direction or in two dimensions. Hold Shift to adjust gaps or type a count. For precise control, choose a chip or select a region, then open **Array**. Set rows, columns and gaps. Click **Preview array** and place the whole group in one edit. With no gap, an output on one chip’s boundary connects to a facing input on its neighbor, by the same touch rule as every other part. Moving the parts apart breaks the contact.

For a ripple adder, build **FULL** with A and B on the left, Sum on the right, Cin on top and Cout directly below on the bottom edge. Stacked copies then pass the carry by touch. Run a bus down beside the A pins and fan it out, then do the same for Sum. Bring B in from a column further out, with wires that bridge across the A bus. In ADD32, build one SLICE4 with its taps and the bus tiles beside it, select them, and repeat it eight times. Each copy's taps move on to the next four bits.

## Reading test results

Open **Timeline** before building or run tests to jump to the first mismatch. Each column represents a test case, a pre-edge clock sample or an emitted program value. Select a column or use the failure buttons. The grid follows the selected sample immediately, outlining incorrect outputs. Drag the top of the drawer to resize it. Right-click a wire to add a probe. Editing with the timeline open refreshes the tests. Run tests explicitly to save a passing solution. For display levels, expected and actual traces follow the physical lamp positions and show both images at the selected sample.

On clocked levels use **Play** to run continuously. Try COURT with A and D for the top paddle and left and right arrows for the bottom one.

## Programming

Build the CPU, instruction control, 16-word BANK, PANEL and EDITOR. The editor combines CURSOR, HEX and ASM with two banks for instructions. Software levels use these saved circuits in fixed sockets. A program can change only the sixteen instruction words. Each level keeps its own program.

Type a mnemonic and optional hexadecimal digit or click the keys. Enter writes through the editor at the cursor. Left and right browse words, Home returns to zero and Backspace replaces the previous word with HLT. Step or Run executes with the selected input. Reset clears the processor and data memory. The checker starts fresh for each input from 0 to F, compares all emitted values in order and requires a halt within 512 clocks.

## Building displays

Display levels start with square lamps on the grid. Wire them directly and move them with Select. The default pitch of three leaves two routing tiles between lamps. Pitch 1 places lamps side by side. **Arrange lamps** changes the pitch and moves the level lamps while leaving the wire layer in place. Undo restores the previous layout.

Select a lamp and drag a corner of its rectangle to resize it. Choose **Lamp area** (Z), click a lamp and drag a rectangle that includes its tile. You can also drag directly from a lamp to use it as one corner. The area can cover wires and other components. Press Delete with a lamp chosen to reset it to a single tile. Press Escape to return to Select.

Zoom out or turn on **Display view** to see solid rectangles. Overlapping areas light up whenever any covering lamp is on. For a seven-segment digit, give three lamps horizontal strips and four lamps vertical strips. For a screen, **Arrange lamps** gives each pixel a square matching the pitch and preserves manually drawn areas. Rectangles move, rotate and mirror with their lamps, including inside saved chips.

The verifier reads the actual positions, from left to right and top to bottom. **Use chip lamps** replaces the level lamps with the visible output lamps of your placed chips. For example, line up four GLYPH chips to supply the 12 × 5 screen. Each row must align, and you can leave extra room between letters.

For debugging, place a **Lamp** from the dock at the end of a wire or beside an output. It takes input on every side and its gold rim distinguishes it from a level lamp. **Display view** fades the circuitry so you can see lamps inside nested chips.

## Finding feedback

A red path traces a combinational cycle, including the affected lanes of bridges and the wiring inside chips. Click **Zoom to loop** to center it. Break the connection or add a Delay if you meant to store a signal. The path updates after each edit.

## Browser saves

The download button in the header saves the current level as a `.relay.json` file. It holds the draft, the input switch settings and every saved chip the draft uses, so the file shows the whole circuit on its own.

The workbench stores drafts, chip revisions, progress, programs and settings in the browser’s IndexedDB under `workbench-v5`. Saves from earlier versions are not loaded, because ports used to carry one bit each.

## Rendering

The board draws on the GPU. Each kind of tile, such as a wire with a given set of arms, a NOT facing east or a port named A, is painted once into a sprite texture, at several levels of detail and in each combination of signal values. Every tile on the board is then one instanced quad that picks its sprite, so panning and zooming upload nothing. Signal values live in a small texture with one entry per net, so a simulation step uploads only that texture. A 2D canvas on top draws chip names, the selection, hover marks and drag previews.

A design keeps its wire tiles in 32×32 chunks of bytes. Copying a design shares every chunk, and the first write to a chunk copies only that chunk, so an edit costs the same on a large board as on a small one. A layout stores its tiles in the same chunks. An edit lays out the board again by changing the previous layout: it takes away the tiles, ports and parts that differ, puts back the new ones, and traces again only the nets that touch them, together with every net a tap joins to them. Within that group it works out each net's width and which bits are the same signal, so the simulator still sees one name per bit. A bus lights up when any of its bits is 1. The new layout copies only the chunks it changes and shares the rest, so earlier layouts used for undo and previews stay valid. Laying out from nothing is the same process starting from an empty board. A placed chip is stored once as a rectangle rather than as its tiles. Every placement of the same chip and turn shares one set of tiles, and a tile inside is looked up only when something asks for it. Placing, moving or deleting a chip costs the same however much is inside it.

The GPU keeps instances per chunk and rebuilds only the chunks an edit replaced, and it skips chunks outside the view. Each chip and turn has one mesh, drawn at each placement on screen with its own block of nets. Zoomed far out, each chip is one picture instead. A new kind of tile adds its sprite to the texture on its own, with its smaller copies, rather than uploading the whole texture again. The minimap paints each chunk once, at one pixel per tile, and each chip once as a picture. Circuit stats are counted only while they are open. Dragging a part or placing one from the sidebar checks only the tiles it would land on and lays out the board once, on drop. A dragged chip is checked as a rectangle and drawn only where the screen shows it.

## Execution and checking

The compiler resolves port aliases and schedules operations in dependency order. Delays read from a snapshot before committing writes. The executor uses typed arrays, generated JavaScript blocks and a compact NOT and OR instruction stream for large networks. Only internal numeric slot indices go into generated code.

Combinational levels check every input except ADD32, which uses directed carry cases and deterministic samples across 65 input bits. Pure exhaustive designs with up to ten inputs compile into exact lookup tables or a native inverter operation. Clocked levels compare pre-edge outputs to a reference model over 1,024 deterministic ticks. This is a sampled check. Clocked chips always run the player's implementation. Inspecting a folded chip evaluates the player's original circuit on demand. Circuit stats include nested tiles and the longest dependency chain in the compiled design.

The CPU has a 4-bit accumulator and a 4-bit program counter. An external instruction source supplies two opcode bits and a 4-bit operand on each tick. The memory challenge implements four 4-bit words. The display challenge drives four ASCII cells from a two-bit character set.

Inter and Lucide assets are bundled with their licenses.
