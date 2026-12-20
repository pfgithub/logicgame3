# Relay — build a computer on a grid

The game listens on `0.0.0.0:8765`. Start with two switches and a light. Join the second switch to the existing wire so either switch can turn on the light. Save that circuit as an OR chip, then learn to keep signals apart with a one-way Diode, and to invert them with NOT.

## Workbench

Keep the grid in view while building and testing. The sidebar holds the objective and a searchable library of player-made chips. The toolbar follows the active tool. A shared simulation bar controls speed, stepping and verification. Scrub the timeline in a resizable drawer and compare intermediate probes with expected outputs. Pin live chip inspectors and follow the breadcrumb back through a nested circuit.

- Pick any challenge. Move its switches and output probes to free tiles on the grid. Components and wires never share a tile. Parts connect by touch: an output side touching an input side connects, and a wire connects only where one of its arms goes into an input, an output or another wire.
- Paint wires directly on the board. Drag to turn corners and end on a wire to join it. Signals at a junction combine with OR. Dragging through a perpendicular wire automatically creates an insulated bridge. This special tile holds two independent signals. Click a bridge to join the signals or a four-way junction to separate them. Parallel brushes preview and connect two, four, eight or sixteen pins in one gesture.
- NOT, a one-way Diode and a one-tick delay are the only primitive chips. Power rails, switches and a clock belong to the test bench. Wire lamps directly on the grid at any spacing. Draw a rectangular light area containing each lamp to create pixels or display segments. Place additional probe lamps over tracks. Display view fades the wiring and keeps lamps visible inside nested chips.
- Save an intermediate chip from My chips or pass the verifier to add a solution to the palette. Each placement preserves the full grid footprint, relative pin positions and original revision of the design.
- Build larger circuits visually by placing and rotating saved chips. Each blueprint contains its original tiles and live signal values. A thin boundary marks the chip. Zoom to inspect the pins or fit the whole design.

## Course

The map is a directed acyclic graph. Follow any ready branch or jump ahead. Completing the initial OR challenge opens routes to inversion, AND and ASCII encoding. Later challenges combine earlier work, including the CPU and the writable display.

1. Logic — wire joins, inversion, AND, XOR and selection.
2. Arithmetic — half and full adders, ripple addition and an ALU.
3. State — a loadable bit, register, counter and addressable RAM.
4. Computer — a small accumulator processor with a clocked instruction interface.
5. Output — a light bar, address decoder, pixel digits, letter patterns, an ASCII text buffer and a player-wired 60-pixel screen.

6. Tiling — put a full adder's carry pins on opposite edges, place four touching copies as a carry slice, then eight slices as a 32-bit adder. Repeat arbitrary patches with Array. Set brush pitch to route widely spaced buses.
7. Dedicated machines — make a stopwatch, sequencer, drawing tablet and two-player lamp court. Play them directly on the bench.
8. Programming tools — build memory banks, a keypad, an instruction encoder, a cursor and an assembly editor. Wire the editor, processor, control and memory into a stored-program computer, then place it in each software level and program it.
9. Software — write programs for seven challenges, then return to hardware to optimize multiplication.

Every challenge exposes a timeline of expected inputs and outputs. Compare results, jump between errors and replay a sample on the circuit grid. The software bench compares emitted values in order.

## Execution

Compile hierarchical designs to topologically ordered operations. Reduce each network's drivers with OR and highlight combinational feedback along its physical path. Delays break cycles. Evaluate small pure chips exhaustively and replace proven functions with native operations or truth tables. Keep large designs compact with typed storage and generated straight-line JavaScript where practical. Test the executor independently with deep circuits, clocked feedback, reuse and equivalence checks. Distinguish exhaustive proofs from sampled functional tests.
