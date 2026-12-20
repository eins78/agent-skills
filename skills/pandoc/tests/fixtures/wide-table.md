# Wide table

A pipe table with a source line longer than 72 characters. Without
`--columns`, pandoc turns that into fixed `<col style="width: …%">` widths.

| Item | Amount | Share | Comment |
|------|-------:|------:|---------|
| Equities | 25,000 | 50 % | A long text cell that makes this source line run well past seventy-two characters in width |
| Bonds | 15,000 | 30 % | Short note |
| Cash | 10,000 | 20 % | Another note |
