start:  LDX #ra
        JMP read2
ra:     STA a
        LDX #rb
        JMP read2
rb:     STA b
        LDA #00
        STA quo
dl:     LDA a
        SUB b
        JPC dfit
        JMP dout
dfit:   STA a
        LDA quo
        ADD #01
        STA quo
        JMP dl
dout:   LDA quo
        LDX #p2
        JMP print
p2:     LDA #' '
        OUT
        LDA a
        LDX #p3
        JMP print
p3:     LDA #0A
        OUT
        JMP start
; Read two decimal digits into A, then jump to the address in X.
read2:  GET
        SUB #'0'
        STA t
        ADD t
        STA u           ; 2t
        ADD u
        STA v           ; 4t
        ADD v           ; 8t
        ADD u           ; 10t
        STA t
        GET
        SUB #'0'
        ADD t
        JMP 00,X
a:      DB 0
b:      DB 0
quo:    DB 0
t:      DB 0
u:      DB 0
v:      DB 0
