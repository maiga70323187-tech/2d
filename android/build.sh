#!/usr/bin/env bash
# Construit Pixanim.apk (Android 7.0 et plus) sans Gradle ni Android Studio.
# Outils (Ubuntu/Debian) : sudo apt-get install openjdk-17-jdk-headless android-sdk-platform-23 aapt dalvik-exchange zipalign apksigner
# Signature : clé dans android/keystore/pixanim-release.jks (non versionnée), mot de passe dans la variable PIXANIM_KS_PASS.
#   Première fois : keytool -genkeypair -keystore keystore/pixanim-release.jks -alias pixanim -keyalg RSA -keysize 4096 -validity 10000
#   Gardez cette clé : sans elle, une mise à jour exige de désinstaller l'appli (et d'effacer ses projets).
set -euo pipefail
cd "$(dirname "$0")"
ROOT=..
OUT=build
JAR=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
KS=${PIXANIM_KEYSTORE:-keystore/pixanim-release.jks}
: "${PIXANIM_KS_PASS:?Définissez PIXANIM_KS_PASS (mot de passe de la clé)}"

rm -rf "$OUT"; mkdir -p "$OUT/assets/www" "$OUT/obj"

# 1. Application web (sans le service worker, inutile dans l'APK)
cp -r "$ROOT/index.html" "$ROOT/css" "$ROOT/js" "$ROOT/fonts" "$ROOT/icons" "$ROOT/manifest.webmanifest" "$ROOT/exemples" "$OUT/assets/www/"

# 2. Code natif → classes.dex
javac -source 8 -target 8 -Xlint:-options -encoding UTF-8 -bootclasspath "$JAR" -classpath "$JAR" -d "$OUT/obj" src/app/pixanim/*.java
dalvik-exchange --dex --min-sdk-version=24 --output="$OUT/classes.dex" "$OUT/obj"

# 3. Paquet : manifeste + ressources + application web + code
aapt package -f -M AndroidManifest.xml -S res -A "$OUT/assets" -I "$JAR" -F "$OUT/unsigned.apk"
(cd "$OUT" && aapt add -f unsigned.apk classes.dex >/dev/null)

# 4. Alignement et signature (schémas v1, v2, v3)
zipalign -f -p 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
apksigner sign --v4-signing-enabled false --ks "$KS" --ks-key-alias pixanim --ks-pass env:PIXANIM_KS_PASS --min-sdk-version 24 --out "$OUT/Pixanim.apk" "$OUT/aligned.apk"
apksigner verify --min-sdk-version 24 "$OUT/Pixanim.apk"
rm -f "$OUT/unsigned.apk" "$OUT/aligned.apk"
ls -l "$OUT/Pixanim.apk"
