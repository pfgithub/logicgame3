# Relay — build a computer from NAND

A browser puzzle game at http://127.0.0.1:8765. Start with one input, a NAND gate and an output. Connect both gate inputs to the same signal to discover inversion. Test both input states, then keep the working circuit as a chip.

## Workbench

- Pick a challenge from the course. Each supplies fixed input and output terminals, a specification, examples and a hint. Challenges stay accessible out of order.
- Place chips on a dotted canvas, drag to arrange, wire outputs to inputs, branch signals and delete mistakes. Toggle inputs to inspect live values. Advance the clock to sample all storage simultaneously.
- NAND and a one-tick delay are the only primitive chips. Power rails, switches, output probes, clock and screen belong to the test bench.
- Run the verifier. A failure points to a concrete counterexample. Passing saves a reusable chip with the level's pin names. Designs and progress live in browser storage. Preserve previous revisions inside dependent chips.
- Provide a textual wiring editor alongside the canvas so repeated structures can be assembled in bulk.

## Course

1. Logic — inverter, AND, OR, XOR and selection.
2. Arithmetic — half and full adders, ripple addition and an ALU.
3. State — a loadable bit, register, counter and addressable RAM.
4. Computer — a small accumulator processor with a clocked instruction interface.
5. Output — character decoding and a writable text display with a live preview.

## Execution

Compile hierarchical designs to topologically ordered operations. Reject combinational feedback and multiple drivers. Delays break cycles. Evaluate small pure chips exhaustively and replace proven functions with native operations or truth tables. Keep large designs compact with typed storage and generated straight-line JavaScript where practical. Test the executor independently with deep circuits, clocked feedback, reuse and equivalence checks. Distinguish exhaustive proofs from sampled functional tests.
