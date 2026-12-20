        LDX #00
loop:   LDA text,X
        JZE done
        OUT
        ADI #01
        JMP loop
done:   HLT
text:   DB 'HELLO, WORLD!', 0
