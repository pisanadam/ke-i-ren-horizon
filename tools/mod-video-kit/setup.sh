#!/bin/bash
# Kurulum: her sey /tmp/kit altina. Ornek: bash tools/mod-video-kit/setup.sh
set -e; H="$(cd "$(dirname "$0")" && pwd)"; R=/tmp/kit; mkdir -p $R/{mc/runs,ed,tool,libm,prof/jars,prof/cls,prof/dec,vid,vosk}
cp -r $H/mc/. $R/mc/; cp $H/ed/* $R/ed/; cp $H/tool/* $R/tool/; chmod +x $R/mc/*.sh
need=""; command -v ffmpeg >/dev/null || need="$need ffmpeg"; command -v Xvfb >/dev/null || need="$need xvfb"; command -v montage >/dev/null || need="$need imagemagick"; [ -f /usr/share/fonts/opentype/inter/InterDisplay-Black.otf ] || need="$need fonts-inter"
ls /usr/lib/jvm 2>/dev/null | grep -q 21 || need="$need openjdk-21-jdk-headless"; dpkg -s libgl1-mesa-dri >/dev/null 2>&1 || need="$need libgl1-mesa-dri libglx-mesa0 libgl1"
[ -z "$need" ] || { apt-get update -qq; DEBIAN_FRONTEND=noninteractive apt-get install -y -qq $need >/dev/null; }
pip install -q numpy pillow scipy cffi tqdm requests 2>&1 | grep -i ' error' || true; pip install -q --no-deps vosk; echo > $R/tool/srt.py
cd $R/mc; [ -d gradle-9.2.1 ] || { curl -sLo g.zip https://services.gradle.org/distributions/gradle-9.2.1-bin.zip; unzip -qo g.zip; rm g.zip; }; echo $R/mc/gradle-9.2.1/bin/gradle > gpath
cd $R/vosk; [ -d vosk-model-small-tr-0.3 ] || { curl -sO https://alphacephei.com/vosk/models/vosk-model-small-tr-0.3.zip; unzip -qo *.zip; }
cd $R/tool; [ -f vf.jar ] || curl -sLo vf.jar https://github.com/Vineflower/vineflower/releases/download/1.11.2/vineflower-1.11.2.jar
curl -s https://maven.fabricmc.net/org/ow2/asm/asm/9.9/asm-9.9.jar -o asm.jar; unset JAVA_TOOL_OPTIONS _JAVA_OPTIONS; javac -cp asm.jar Redir.java
curl -s https://api.modrinth.com/v2/user/mOzJUm89/projects > $R/prof/p.json; python3 -I dl.py $R/prof
for d in $R/prof/jars/*/; do s=$(basename $d); java -cp asm.jar:. Redir $d/mod.jar $R/libm/$s.jar 2>/dev/null || echo "Redir atlandi: $s"; done
echo KURULUM TAMAM
