with open(r'C:\Users\ANURAG\.gemini\antigravity\scratch\streamx\android\app\build.gradle', 'r', encoding='utf-8') as f:
    text = f.read()

old_needle = 'println("[StreamX] Patched Android-autolinking.cmake!")\n                }\n            }'
new_addition = '''println("[StreamX] Patched Android-autolinking.cmake!")
                }
            }
            [
                "react-native-safe-area-context/android/build/generated/source/codegen/jni/CMakeLists.txt",
                "@react-native-async-storage/async-storage/android/build/generated/source/codegen/jni/CMakeLists.txt",
                "@lunarr/vlc-player/android/build/generated/source/codegen/jni/CMakeLists.txt"
            ].each { relPath ->
                def cmFile = file("${projectRoot}/node_modules/${relPath}")
                if (cmFile.exists()) {
                    def cmText = cmFile.text
                    if (cmText.contains("CONFIGURE_DEPENDS *.cpp") && !cmText.contains("RELATIVE")) {
                        cmFile.text = cmText.replace("CONFIGURE_DEPENDS *.cpp", "CONFIGURE_DEPENDS RELATIVE \\${CMAKE_CURRENT_SOURCE_DIR} *.cpp")
                        println("[StreamX] Patched ${relPath} with RELATIVE source paths for Windows Ninja!")
                    }
                }
            }'''

# Normalize newlines for matching
is_crlf = '\r\n' in text
norm_text = text.replace('\r\n', '\n')
if old_needle in norm_text:
    norm_text = norm_text.replace(old_needle, new_addition)
    if is_crlf:
        norm_text = norm_text.replace('\n', '\r\n')
    with open(r'C:\Users\ANURAG\.gemini\antigravity\scratch\streamx\android\app\build.gradle', 'w', encoding='utf-8') as f:
        f.write(norm_text)
    print("SUCCESS")
else:
    print("NEEDLE NOT FOUND")
