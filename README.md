# Relay

Run `npm start` with Python 3 and npm available, then open [the workbench](http://127.0.0.1:8765/). No dependency install or build is required. Run `npm test` with Node 22 or later to exercise the course and benchmark the executor. The original design is in [GAME.md](GAME.md).

## Playing

Connect two pins by clicking them or dragging between them. Wire a source to as many destinations as needed. Reconnecting an input replaces its previous wire. Click a wire or chip and press Delete to remove it. Drag empty space to pan and scroll to zoom.

Toggle the switches to try inputs. Tick advances every delay simultaneously. Shift-click Tick to advance 1,000 cycles with the same inputs. Reset clears all stored bits. Editing the wiring also resets simulation time.

Run tests to save a solution to your palette. My chips can also save an intermediate design using the current level's pin interface. Each placement keeps the version used when it was placed. Progress is stored in IndexedDB for the current browser and origin.

## Large designs

The code button opens a text editor with a pin reference. Use one assignment per line. For example, in the first level, this circuit toggles on every tick. It illustrates feedback and does not satisfy the inverter challenge.

```
state = DELAY(flip.Y)
flip = NAND(state.Q, state.Q)
Y = state.Q
```

Forward references are allowed. `_` means an open input. `HIGH()` and `LOW()` provide constant Y outputs. An old placement can appear as a revision ID such as `c1`. Above 700 top-level instances the editor shows a collapsed circuit. Switches, probes, simulation and text editing still work. Hierarchical designs can contain many more gates inside a single placed chip.

## Execution and checking

The compiler resolves port aliases and schedules operations in dependency order. Delays read from a snapshot before committing writes. The executor uses typed arrays, generated JavaScript blocks and a compact NAND instruction stream for large networks. Only internal numeric slot indices go into generated code.

Combinational levels check every input, and pure designs with up to ten inputs compile into exact lookup tables or a native inverter operation. Clocked levels compare pre-edge outputs to a reference model over 1,024 deterministic ticks. This is a sampled check. Clocked chips always run the player's implementation.

The CPU has a 4-bit accumulator and a 4-bit program counter. An external instruction source supplies two opcode bits and a 4-bit operand on each tick. The memory challenge implements four 4-bit words. The display challenge drives four ASCII cells from a two-bit character set.

Inter and Lucide assets are bundled with their licenses.
