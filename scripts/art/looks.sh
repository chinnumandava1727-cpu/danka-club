cd /home/claude/art; . /home/claude/bl/bin/activate
for g in rummy poker danka; do for l in midnight maroon lotus sunset onyx; do [ -f looks/$g-$l.png ] && continue; python table.py $g $l looks/tmp-$g-$l.png 2.0 16 >/dev/null 2>&1 && mv looks/tmp-$g-$l.png looks/$g-$l.png; echo $g $l $(date +%T) >> looks/log; done; done; echo done >> looks/log
