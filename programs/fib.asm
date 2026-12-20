        LDA #00
        STA a
        LDA #01
        STA b
        JMP first
loop:   LDA #' '
        OUT
first:  LDA a
        LDX #back
        JMP print
back:   LDA a           ; a, b = b, a + b
        ADD b
        STA c
        LDA b
        STA a
        LDA c
        STA b
        JPC last        ; a + b no longer fits: a is the last
        JMP loop
last:   LDA #' '
        OUT
        LDA a
        LDX #fin
        JMP print
fin:    HLT
a:      DB 0
b:      DB 0
c:      DB 0
