        LDA #02
        STA n0
        LDA #00
        STA sep
cand:   LDA #02
        STA dv
try:    LDA dv          ; no divisor below 10, or below the number: prime
        SUB n0
        JPC prime
        LDA dv
        EOR #0A
        JZE prime
        LDA n0
mod:    SUB dv
        JPC mod
        ADD dv
        JZE notp
        LDA dv
        ADD #01
        STA dv
        JMP try
prime:  LDA sep
        JZE nosep
        LDA #' '
        OUT
nosep:  LDA #01
        STA sep
        LDA n0
        LDX #notp
        JMP print
notp:   LDA n0
        ADD #01
        STA n0
        SUB #64
        JPC fin
        JMP cand
fin:    HLT
n0:     DB 0
dv:     DB 0
sep:    DB 0
