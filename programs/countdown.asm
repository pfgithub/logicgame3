        GET
loop:   OUT
        SUB #'0'
        JZE done
        ADD #'0'
        SUB #01
        JMP loop
done:   HLT
