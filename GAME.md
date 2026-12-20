# Relay — build a computer on a grid

The game listens on `0.0.0.0:8765`. Start with two switches and a light. Join the second switch to the existing wire so either switch can turn on the light. Then learn to invert signals with NOT and keep them apart with a one-way Diode, and build your way up to an 8-bit computer you program by typing into it.

## Workbench

Keep the grid in view while building and testing. The sidebar holds the objective and a searchable library of player-made chips. The toolbar follows the active tool. A shared simulation bar controls speed, stepping and verification. Scrub the timeline in a resizable drawer and compare intermediate probes with expected outputs. Pin live chip inspectors and follow the breadcrumb back through a nested circuit.

- Pick any challenge. Move its switches and output probes to free tiles on the grid. Components and wires never share a tile. Parts connect by touch: an output side touching an input side connects, and a wire connects only where one of its arms goes into an input, an output or another wire.
- Paint wires directly on the board. Drag to turn corners and end on a wire to join it. Signals at a junction combine with OR. Dragging through a perpendicular wire automatically creates an insulated bridge. This special tile holds two independent signals. Click a bridge to join the signals or a four-way junction to separate them. Parallel brushes preview and connect two, four, eight or sixteen pins in one gesture.
- NOT, a one-way Diode and a one-tick delay are the only primitive chips. Power rails, switches and a clock belong to the test bench. Wire lamps directly on the grid at any spacing. Draw a rectangular light area containing each lamp to create pixels or display segments. Place additional probe lamps over tracks. Display view fades the wiring and keeps lamps visible inside nested chips.
- Save an intermediate chip from My chips or pass the verifier to add a solution to the palette. Each placement preserves the full grid footprint, relative pin positions and original revision of the design.
- Build larger circuits visually by placing and rotating saved chips. Each blueprint contains its original tiles and live signal values. A thin boundary marks the chip. Zoom to inspect the pins or fit the whole design.

## Course

The map is a directed acyclic graph. Follow any ready branch or jump ahead. Each part and tool appears where it is first needed: wires and joins at OR, NOT, the Diode at TAP, the Delay at DELAY, bridges at XOR, the multi-wire brush at the 4-bit adder and byte selector, the Lamp at BAR, and Low and High at COUNT.

1. Gates — joins, NOT, one-way signals, NOR, AND, a delay line and a blinker.
2. Logic — XOR, selectors and decoders.
3. Arithmetic, memory and displays — adders up to 8 bits with subtraction and comparison, wide selectors and decoders, bits, registers, a counter, 16 bytes of memory tiled into 256, a light bar, a digit, a 5 × 7 font, a hex keypad, a key latch, character cells, a cursor and a 32 × 8 terminal.
4. The computer — an ALU, an instruction decoder and an 8-bit processor, joined to 256 bytes of RAM and a key latch, then a front panel with a hex loader.
5. Programs — typed into your own machine: HELLO, ECHO, a hex-to-binary printer, an assembler, then COUNTDOWN, FIB, MUL, DIV, PRIMES, REVERSE and SORT written with it.

Every challenge exposes a timeline of expected inputs and outputs. Compare results, jump between errors and replay a sample on the circuit grid. Program levels compare the text the machine prints.

## Execution

Compile hierarchical designs to topologically ordered operations. Reduce each network's drivers with OR and highlight combinational feedback along its physical path. Delays break cycles. Evaluate small pure chips exhaustively and replace proven functions with native operations or truth tables. Keep large designs compact with typed storage and generated straight-line JavaScript where practical. Test the executor independently with deep circuits, clocked feedback, reuse and equivalence checks. Distinguish exhaustive proofs from sampled functional tests.
