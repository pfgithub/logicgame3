# Relay

Run `npm start` with Python 3 and npm available, then open [the workbench](http://127.0.0.1:8765/). The server listens on all interfaces at `0.0.0.0:8765`. No dependency install or build is required. Run `npm test` with Node 22 or later to exercise the course and benchmark the executor. The game outline is in [GAME.md](GAME.md).

## Course map

Open **Levels** to see the 21 challenges. Each connection points from an earlier build to one that can use it. A challenge becomes Ready when all its suggested predecessors are complete. You can open any challenge at any time. After passing a level, choose from all ready builds, with direct successors first. Existing solutions keep their chip revisions and progress.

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

## Building displays

Open **Light panel → Build** on any level. Choose the dimensions, then assign an output to each lamp. **Connect all** assigns all the pins in order. You can give several lamps the same signal or leave a lamp dark. Save the panel and wire the output pins on the grid. Saved chips retain the panel. Use the sidebar selector to watch individual instances in a larger circuit.

The display challenges test the actual lamp arrangement. Build a three-light bar, then try a 3 × 5 digit or letter display. The ASCII encoder and text buffer produce raw bytes. To build the final screen, route each byte’s low two bits to your own letter display, then connect the 60 pixel outputs to a 12 × 5 panel. Each 3 × 5 group runs from top left to bottom right. The simulator never converts bytes into rendered text.

## Browser saves

The tile editor uses its own record in the same IndexedDB database. On first use it attempts to route previous grid designs onto tiles and checks the resulting connections. Designs that cannot be routed, or contain more than 500 top-level parts, stay in the original record. The original save is preserved.

## Execution and checking

The compiler resolves port aliases and schedules operations in dependency order. Delays read from a snapshot before committing writes. The executor uses typed arrays, generated JavaScript blocks and a compact NOT and OR instruction stream for large networks. Only internal numeric slot indices go into generated code.

Combinational levels check every input, and pure designs with up to ten inputs compile into exact lookup tables or a native inverter operation. Clocked levels compare pre-edge outputs to a reference model over 1,024 deterministic ticks. This is a sampled check. Clocked chips always run the player's implementation. Inspecting a folded chip evaluates the player's original circuit on demand. Circuit stats include nested tiles and the longest dependency chain in the compiled design.

The CPU has a 4-bit accumulator and a 4-bit program counter. An external instruction source supplies two opcode bits and a 4-bit operand on each tick. The memory challenge implements four 4-bit words. The display challenge drives four ASCII cells from a two-bit character set.

Inter and Lucide assets are bundled with their licenses.
