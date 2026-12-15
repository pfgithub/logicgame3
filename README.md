# Relay

Run `npm start` with Python 3 and npm available, then open [the workbench](http://127.0.0.1:8765/). The server listens on all interfaces at `0.0.0.0:8765`. No dependency install or build is required. Run `npm test` with Node 22 or later to exercise the course and benchmark the executor. The game outline is in [GAME.md](GAME.md).

## Course map

Open **Levels** to see the 55 challenges. Each connection points from an earlier build to one that can use it. A challenge becomes Ready when all its suggested predecessors are complete. You can open any challenge at any time. After passing a level, choose from all ready builds, with direct successors first. Existing solutions keep their chip revisions and progress.

## Playing

Drag from B to the wire between A and Y. A dot marks the junction, which combines signals with OR. Blue means 1.

**Crossing wires** is a single stroke. Drag straight through an existing wire to make an insulated bridge. Stop on a wire to join it. Click a bridge or a four-way junction to switch between them. Hover over a bridge to inspect both signals. Erasing along one lane leaves the other connected.

Choose a component in the Build dock, then click a tile to place it. NOT and Delay take input on the left and drive the right edge. Drop either gate on a straight wire or draw the wire through the gate. Press R to align it with a vertical wire. A bend, junction or bridge cannot hold an inline gate.

Select moves terminals and parts. Moving or deleting a gate leaves the wire underneath connected. Erasing the wire leaves the gate in place. Box-select the wire tiles too if you want to move them together. Saved chips keep their physical cells, including nested chips. You can build in the empty spaces. Connect to violet terminals on an unused edge.

| Control | Action |
| --- | --- |
| W | Paint wires |
| 1, 2, 4, 8 | Set the number of parallel wires |
| E or right-drag | Erase wires |
| V | Select a tile or chip, or drag a rectangle from empty space |
| R / F | Rotate or mirror the selection or preview |
| I | Pick a component from the board |
| Shift | Constrain a wire to one axis or repeat a placement |
| Ctrl C / Ctrl V / Ctrl D | Copy, paste or duplicate parts and wires |
| Delete | Remove selection |
| Ctrl Z / Ctrl Shift Z | Undo / redo |
| Esc | Cancel the current gesture |
| H or middle-drag | Pan |
| Scroll | Zoom around the pointer |
| Space | Advance one tick |

Toggle the switches to try inputs. Tick advances every delay simultaneously. Shift-click Tick to advance 1,000 cycles with the same inputs. Reset clears all stored bits. Editing the wiring also resets simulation time.

Run tests to save a solution to your palette. My chips can also save an intermediate design using the current level's pin interface. Each placement keeps the version used when it was placed. Progress is stored in IndexedDB for the current browser and origin.

## Wiring multiple bits

Choose 8 and start on the first pin of a column. Drag to the first pin of a second column. Check the preview and release to connect the eight pairs. The brush also recognizes rows. Extra lanes start below a horizontal stroke or to the right of a vertical stroke. Leave room for the whole bus to turn. The toolbar includes a 16-lane brush. A single undo reverses the whole stroke. Switch back to 1 for branches and individual connections.

Use **Pitch** to space lanes 1–128 tiles apart. A pitch of 3 leaves two free tiles between tracks. Set pitch before drawing. The hover preview, bends and offset bank connections all use this distance.

## Building with copies

Choose a chip or select a region, then open **Array**. Set rows, columns and gaps. Click **Preview array** and place the whole group in one edit. With no gap, an output on one chip’s boundary connects to a facing input on its neighbor. Level terminals can also dock with matching chip pins. Moving the parts apart breaks the contact.

For a ripple adder, build **FULL** with A and B on the left, Sum on the right, Cin on top and Cout directly below on the bottom edge. **Align pins** attempts to extend existing connections to those edges without changing the netlist. Verify FULL and choose **Stack FULL** in SLICE4. Verify the slice and choose **Stack SLICE4** in ADD32. Stack replaces the workbench in one undoable edit. The original ADD4 still has no carry input.

## Reading test results

Open **Test timeline** before building or run tests to jump to the first mismatch. Each column represents a test case, a pre-edge clock sample or an emitted program value. Select a column or use the failure buttons. **Inspect on grid** replays prior clocks from reset and applies the selected input. For display levels, expected and actual traces follow the physical lamp positions and show both images at the selected sample.

On clocked levels use **Play** to run continuously. Try COURT with A and D for the top paddle and left and right arrows for the bottom one.

## Programming

Build the CPU, instruction control, 16-word BANK, PANEL and EDITOR. The editor combines CURSOR, HEX and ASM with two banks for instructions. Software levels use these saved circuits in fixed sockets. A program can change only the sixteen instruction words. Each level keeps its own program.

Type a mnemonic and optional hexadecimal digit or click the keys. Enter writes through the editor at the cursor. Left and right browse words, Home returns to zero and Backspace replaces the previous word with HLT. Step or Run executes with the selected input. Reset clears the processor and data memory. The checker starts fresh for each input from 0 to F, compares all emitted values in order and requires a halt within 512 clocks.

## Building displays

Display levels start with square lamps on the grid. Wire them directly and move them with Select. The default pitch of three leaves two routing tiles between lamps. Pitch 1 places lamps side by side. **Arrange lamps** changes the pitch and moves the level lamps while leaving the wire layer in place. Undo restores the previous layout.

Choose **Lamp area** (Z), click a lamp and drag a rectangle that includes its tile. You can also drag directly from a lamp to use it as one corner. The area can cover wires and other components. Press Delete with a lamp chosen to reset it to a single tile. Press Escape to return to wiring.

Zoom out or turn on **Display view** to see solid rectangles. Overlapping areas light up whenever any covering lamp is on. For a seven-segment digit, give three lamps horizontal strips and four lamps vertical strips. For a screen, **Arrange lamps** gives each pixel a square matching the pitch and preserves manually drawn areas. Rectangles move, rotate and mirror with their lamps, including inside saved chips.

The verifier reads the actual positions, from left to right and top to bottom. **Use chip lamps** replaces the level lamps with the visible output lamps of your placed chips. For example, line up four GLYPH chips to supply the 12 × 5 screen. Each row must align, and you can leave extra room between letters.

For debugging, place a **Lamp** from the dock over a wire. Its gold rim distinguishes it from a level lamp. It observes the signal without interrupting it. **Display view** fades the circuitry so you can see lamps inside nested chips. Older wired display drafts retain their output pins until you choose **Arrange lamps**. Existing saved revisions retain their original connections.

## Finding feedback

A red path traces a combinational cycle, including the affected lanes of bridges and the wiring inside chips. Click **Zoom to loop** to center it. Break the connection or add a Delay if you meant to store a signal. The path updates after each edit.

## Browser saves

The tile editor uses its own record in the same IndexedDB database. On first use it attempts to route previous grid designs onto tiles and checks the resulting connections. Designs that cannot be routed, or contain more than 500 top-level parts, stay in the original record. The original save is preserved.

## Execution and checking

The compiler resolves port aliases and schedules operations in dependency order. Delays read from a snapshot before committing writes. The executor uses typed arrays, generated JavaScript blocks and a compact NOT and OR instruction stream for large networks. Only internal numeric slot indices go into generated code.

Combinational levels check every input except ADD32, which uses directed carry cases and deterministic samples across 65 input bits. Pure exhaustive designs with up to ten inputs compile into exact lookup tables or a native inverter operation. Clocked levels compare pre-edge outputs to a reference model over 1,024 deterministic ticks. This is a sampled check. Clocked chips always run the player's implementation. Inspecting a folded chip evaluates the player's original circuit on demand. Circuit stats include nested tiles and the longest dependency chain in the compiled design.

The CPU has a 4-bit accumulator and a 4-bit program counter. An external instruction source supplies two opcode bits and a 4-bit operand on each tick. The memory challenge implements four 4-bit words. The display challenge drives four ASCII cells from a two-bit character set.

Inter and Lucide assets are bundled with their licenses.
