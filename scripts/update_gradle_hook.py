with open(r'C:\Users\ANURAG\.gemini\antigravity\scratch\streamx\android\app\build.gradle', 'r', encoding='utf-8') as f:
    text = f.read()

# Replace afterEvaluate block with clean sync hook
start_idx = text.find('afterEvaluate {')
if start_idx != -1:
    clean_block = '''afterEvaluate {
    tasks.matching { it.name.startsWith("configureCMake") || it.name.startsWith("buildCMake") }.configureEach {
        doFirst {
            def safeAreaJni = file("${projectRoot}/node_modules/react-native-safe-area-context/android/src/main/jni")
            def codegenDir = file("${projectRoot}/node_modules/react-native-safe-area-context/android/build/generated/source/codegen/jni")
            def commonDir = file("${projectRoot}/node_modules/react-native-safe-area-context/common/cpp/react/renderer/components/safeareacontext")
            def targetComp = file("${safeAreaJni}/react/renderer/components/safeareacontext")
            targetComp.mkdirs()
            if (commonDir.exists()) {
                copy { from commonDir; into targetComp }
            }
            if (codegenDir.exists()) {
                def codegenComp = file("${codegenDir}/react/renderer/components/safeareacontext")
                if (codegenComp.exists()) {
                    copy { from codegenComp; into targetComp }
                }
                def genCpp = file("${codegenDir}/safeareacontext-generated.cpp")
                if (genCpp.exists()) {
                    copy { from genCpp; into safeAreaJni }
                }
            }
        }
    }
}
'''
    text = text[:start_idx] + clean_block
    with open(r'C:\Users\ANURAG\.gemini\antigravity\scratch\streamx\android\app\build.gradle', 'w', encoding='utf-8') as f:
        f.write(text)
    print("SUCCESS")
else:
    print("afterEvaluate not found")
