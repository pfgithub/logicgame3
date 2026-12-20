start:  LDX #00
read:   GET
        EOR #0A
        JZE back
        EOR #0A
        STA buf,X
        ADI #01
        JMP read
back:   ADI #FF         ; one back, with C on unless X was 0
        JPC put
        LDA #0A
        OUT
        JMP start
put:    LDA buf,X
        OUT
        JMP back
buf:    DB 0
