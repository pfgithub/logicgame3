start:  GET
        SUB #'0'
        STA a
        GET
        SUB #'0'
        STA b
        LDA #00
        STA p
mloop:  LDA b
        JZE done
        SUB #01
        STA b
        LDA p
        ADD a
        STA p
        JMP mloop
done:   LDA p
        LDX #nl
        JMP print
nl:     LDA #0A
        OUT
        JMP start
a:      DB 0
b:      DB 0
p:      DB 0
