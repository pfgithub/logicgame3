; Print A in decimal, then jump to the address in X. Uses n, d, q and lead.
print:  STA n
        LDA #00
        STA lead
        LDA #64
        STA d
pdigit:  LDA #00
        STA q
pcount:  LDA n
        SUB d
        JPC pfits
        JMP pshow
pfits:   STA n
        LDA q
        ADD #01
        STA q
        JMP pcount
pshow:   LDA d
        EOR #01
        JZE plast        ; the ones pdigit always shows
        LDA q
        ORI lead
        JZE pnxt         ; no leading zeros
        STA lead
plast:   LDA q
        ADD #'0'
        OUT
        LDA d
        EOR #01
        JZE pret
pnxt:    LDA d           ; 100, then 10, then 1
        EOR #64
        JZE pten
        LDA #01
        STA d
        JMP pdigit
pten:    LDA #0A
        STA d
        JMP pdigit
pret:    JMP 00,X
n:      DB 0
d:      DB 0
q:      DB 0
lead:   DB 0
