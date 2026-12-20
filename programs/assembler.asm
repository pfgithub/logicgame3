; The course's assembler, typed in at 80 with JMP 80 at 00. It echoes each
; line, writes its two bytes from 00 on, and runs them on an empty line.
; T is its one variable, at FF.
        ORG 80
start:  LDX #00
line:   GET
        OUT
        STA FF
        EOR #0A
        JZE 00          ; an empty line runs the program
        GET
        OUT
        GET
        OUT
        EOR FF          ; first letter XOR last
        ANA #0F
        EOR #0C
        STA 00,X
        LDA #00
        STA 01,X
        GET             ; a space, or the end of the line
        OUT
        EOR #0A
        JZE next
        GET             ; '#' or the first digit
        OUT
        EOR #23
        JZE imm
        EOR #23
hi:     SUB #3A         ; a hex digit's value
        JPC hi1
        ADD #07
hi1:    ADD #03
        STA FF          ; times 16
        ADD FF
        STA FF
        ADD FF
        STA FF
        ADD FF
        STA FF
        ADD FF
        STA 01,X
        GET
        OUT
        SUB #3A
        JPC lo1
        ADD #07
lo1:    ADD #03
        ORI 01,X
        STA 01,X
tail:   GET             ; ",X" marks indexing; the line ends at a newline
        OUT
        EOR #0A
        JZE next
        LDA 00,X
        ORI #20
        STA 00,X
        JMP tail
next:   ADI #02
        JMP line
imm:    LDA 00,X
        ORI #10
        STA 00,X
        GET
        OUT
        JMP hi
