; Two hex digits, echoed, then "=", eight bits and a newline.
start:  GET
        OUT
        SUB #3A
        JPC h1
        ADD #07
h1:     ADD #03
        STA t
        ADD t
        STA t
        ADD t
        STA t
        ADD t
        STA t
        ADD t
        STA t
        GET
        OUT
        SUB #3A
        JPC l1
        ADD #07
l1:     ADD #03
        ORI t
        STA t
        LDA #'='
        OUT
        LDX #F8         ; eight bits: X counts up to 0
bit:    LDA t
        ADD t           ; the top bit falls into C
        STA t
        LDA #'0'
        JPC one
        JMP put
one:    LDA #'1'
put:    OUT
        ADI #01
        JPC end
        JMP bit
end:    LDA #0A
        OUT
        JMP start
t:      DB 0
