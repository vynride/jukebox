#!/usr/bin/env bash
# Synthesize six original instrumental loops for Ghar Se Door with ffmpeg.
# Everything is generated from pure sine/noise math — no samples, no
# copyrighted material. Output: mono MP3, ~24-32s, well under 1 MB each.
set -euo pipefail

OUT="$(cd "$(dirname "$0")/.." && pwd)/public/audio"
mkdir -p "$OUT"

enc() { # enc <outfile> <filtergraph producing [out]>
  ffmpeg -y -hide_banner -loglevel error -filter_complex "$2" -map "[out]" \
    -ac 1 -ar 44100 -b:a 112k "$OUT/$1"
}

# 1. bombay-90s-groove — warm dholak-ish groove at 92bpm + major-third drone
enc bombay-90s-groove.mp3 "
aevalsrc='0.55*sin(2*PI*140*t)*exp(-28*mod(t\,0.652))':d=30:s=44100[dhol];
aevalsrc='0.28*sin(2*PI*230*t)*exp(-50*mod(t+0.326\,0.652))':d=30:s=44100[dha];
aevalsrc='0.10*sin(2*PI*1750*t)*exp(-80*mod(t\,0.163))':d=30:s=44100[tick];
aevalsrc='0.10*sin(2*PI*220*t)+0.08*sin(2*PI*277.2*t)+0.07*sin(2*PI*329.6*t*(1+0.002*sin(2*PI*5.5*t)))':d=30:s=44100[drone];
[dhol][dha][tick][drone]amix=inputs=4:normalize=0,aecho=0.6:0.4:120:0.25,alimiter=limit=0.9[out]"

# 2. highway-dhun — slow night-highway pulse, low drone, wandering whistle
enc highway-dhun.mp3 "
aevalsrc='0.5*sin(2*PI*95*t)*exp(-18*mod(t\,0.833))':d=32:s=44100[thump];
aevalsrc='0.12*sin(2*PI*110*t)+0.10*sin(2*PI*164.8*t)':d=32:s=44100[drone];
aevalsrc='0.12*sin(2*PI*(392+24*sin(2*PI*0.11*t))*t/(1+0.00003*t))*(0.6+0.4*sin(2*PI*0.25*t))':d=32:s=44100[whistle];
[thump][drone][whistle]amix=inputs=3:normalize=0,aecho=0.7:0.5:300:0.3,alimiter=limit=0.9[out]"

# 3. tapri-tabla — brisk chai-stall tabla ticks at 120bpm
enc tapri-tabla.mp3 "
aevalsrc='0.5*sin(2*PI*180*t)*exp(-35*mod(t\,0.5))':d=24:s=44100[na];
aevalsrc='0.3*sin(2*PI*285*t)*exp(-55*mod(t+0.25\,0.5))':d=24:s=44100[tin];
aevalsrc='0.12*sin(2*PI*2200*t)*exp(-90*mod(t+0.125\,0.25))':d=24:s=44100[cup];
aevalsrc='0.08*sin(2*PI*261.6*t)+0.06*sin(2*PI*392*t)':d=24:s=44100[hum];
[na][tin][cup][hum]amix=inputs=4:normalize=0,aecho=0.5:0.3:90:0.2,alimiter=limit=0.9[out]"

# 4. night-bus-riff — moody E-minor drone, deep 60bpm pulse, slow tremolo
enc night-bus-riff.mp3 "
aevalsrc='0.5*sin(2*PI*55*t)*exp(-12*mod(t\,1.0))':d=32:s=44100[pulse];
aevalsrc='(0.14*sin(2*PI*164.8*t)+0.11*sin(2*PI*196*t)+0.09*sin(2*PI*246.9*t))*(0.55+0.45*sin(2*PI*0.4*t))':d=32:s=44100[pad];
aevalsrc='0.10*sin(2*PI*(329.6+3*sin(2*PI*0.07*t))*t)*(0.5+0.5*sin(2*PI*0.13*t))':d=32:s=44100[lead];
[pulse][pad][lead]amix=inputs=3:normalize=0,aecho=0.7:0.6:420:0.35,alimiter=limit=0.9[out]"

# 5. bedroom-tape-loop — mellow bells over soft tape hiss, gentle wobble
enc bedroom-tape-loop.mp3 "
aevalsrc='0.30*sin(2*PI*523.25*(1+0.001*sin(2*PI*3*t))*t)*exp(-3*mod(t\,3.5))':d=28:s=44100[bell1];
aevalsrc='0.22*sin(2*PI*659.25*t)*exp(-3*mod(t+1.75\,3.5))':d=28:s=44100[bell2];
aevalsrc='0.16*sin(2*PI*392*t)*exp(-2*mod(t+0.9\,7))':d=28:s=44100[bell3];
anoisesrc=colour=pink:amplitude=0.012:d=28:seed=7[hiss];
[bell1][bell2][bell3][hiss]amix=inputs=4:normalize=0,aecho=0.6:0.5:250:0.3,alimiter=limit=0.9[out]"

# 6. harmonium-drift — sustained reed-organ chord, slow breathing vibrato
enc harmonium-drift.mp3 "
aevalsrc='(0.16*sin(2*PI*220*t)+0.13*sin(2*PI*275*t)+0.11*sin(2*PI*330*t)+0.06*sin(2*PI*440*t*(1+0.003*sin(2*PI*4.8*t))))*(0.7+0.3*sin(2*PI*0.16*t))':d=30:s=44100[reed];
aevalsrc='0.08*sin(2*PI*110*t)':d=30:s=44100[bass];
[reed][bass]amix=inputs=2:normalize=0,aecho=0.5:0.4:180:0.25,alimiter=limit=0.9[out]"

ls -la "$OUT"
for f in "$OUT"/*.mp3; do
  ffprobe -v error -show_entries format=duration -of csv=p=0 "$f" | xargs printf '%s %ss\n' "$(basename "$f")"
done
