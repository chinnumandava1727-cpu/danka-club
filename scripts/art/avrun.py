import sys; sys.argv=sys.argv; exec(open('/home/claude/art/av.py').read())
px,sm=int(sys.argv[1]),int(sys.argv[2])
for i in (map(int,sys.argv[3].split(',')) if len(sys.argv)>3 else range(len(CH))): render(i,f'/home/claude/art/fin/av{i}.png',px,sm)
