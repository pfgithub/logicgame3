; Store the line ending in 0, then print and remove the smallest, marking it
; FF, until only FF is left.
start:  LDX #00
read:   GET
        EOR #0A
        JZE got
        EOR #0A
        STA buf,X
        ADI #01
        JMP read
got:    STA buf,X       ; A is 0 here
pass:   LDA #FF
        STA min
        LDX #00
scan:   LDA buf,X
        JZE scanned
        SUB min
        JPC skip
        LDA buf,X
        STA min
skip:   ADI #01
        JMP scan
scanned: LDA min
        EOR #FF
        JZE fin
        LDA min
        OUT
        LDX #00
find:   LDA buf,X
        EOR min
        JZE found
        ADI #01
        JMP find
found:  LDA #FF
        STA buf,X
        JMP pass
fin:    LDA #0A
        OUT
        JMP start
min:    DB 0
buf:    DB 0
