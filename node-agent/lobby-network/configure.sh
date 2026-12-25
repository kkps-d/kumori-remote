#!/bin/sh
set -eu

signaling_ip=$1
signaling_port=$2
turn_ip=$3
turn_port=$4
relay_range=$5
has_lobby=$6

ip link show dev stream0 >/dev/null
lobby_input=
lobby_output=
if [ "$has_lobby" = 1 ]; then
    lobby_subnet=$(ip -4 route show dev lobby0 proto kernel scope link | cut -d ' ' -f 1)
    test -n "$lobby_subnet"
    if [ -n "$(ip -4 route show default dev lobby0)" ]; then
        ip -4 route del default dev lobby0
    fi
    ip -4 route replace 224.0.0.0/4 dev lobby0
    ip -4 route replace broadcast 255.255.255.255/32 dev lobby0
    destinations="{ $lobby_subnet, 224.0.0.0/4, 255.255.255.255 }"
    lobby_input="iifname \"lobby0\" ip saddr $lobby_subnet ip daddr $destinations accept"
    lobby_output="oifname \"lobby0\" ip saddr $lobby_subnet ip daddr $destinations accept"
fi
ip -4 route get "$signaling_ip" | grep -q ' dev stream0 '
ip -4 route get "$turn_ip" | grep -q ' dev stream0 '

# No game process runs until this transaction has installed both chains.
nft -f - <<RULES
table inet kumori_lobby {
    chain input {
        type filter hook input priority 0; policy drop;
        iifname "lo" accept
        $lobby_input
        iifname "stream0" ip saddr $signaling_ip tcp sport $signaling_port ct state established accept
        iifname "stream0" ip saddr $turn_ip udp sport { $turn_port, $relay_range } accept
    }
    chain forward {
        type filter hook forward priority 0; policy drop;
    }
    chain output {
        type filter hook output priority 0; policy drop;
        oifname "lo" accept
        $lobby_output
        oifname "stream0" ip daddr $signaling_ip tcp dport $signaling_port accept
        oifname "stream0" ip daddr $turn_ip udp dport { $turn_port, $relay_range } accept
    }
}
RULES
