import java.util.Properties

plugins {
    id("com.android.application")
}

val keystorePropsFile = rootProject.file("keystore.properties")
val keystoreProps = Properties().apply {
    if (keystorePropsFile.exists()) {
        keystorePropsFile.inputStream().use { load(it) }
    }
}
val hasReleaseKeystore = keystorePropsFile.exists() && !keystoreProps.getProperty("storeFile").isNullOrBlank()

val coreOnly = providers.gradleProperty("coreOnly").isPresent
val coreVersion = providers.gradleProperty("coreVersion").getOrElse("1.19.35")
if (coreOnly) {
    require(coreVersion.matches(Regex("""\d{1,3}\.\d{1,3}\.\d{1,3}""")))
    layout.buildDirectory.set(layout.projectDirectory.dir("build/coreOnly"))
}

android {
    namespace = "com.clashlite.app"
    compileSdk = 35

    defaultConfig {
        applicationId = if (coreOnly) "com.clashlite.core" else "com.clashlite.app"
        minSdk = 24
        targetSdk = 34
        versionCode = if (coreOnly) coreVersion.split(".").fold(0) { n, v -> n * 1000 + v.toInt() } else 12
        versionName = if (coreOnly) coreVersion else "1.1.5"
        ndk {
            abiFilters += listOf("arm64-v8a")
        }
    }

    if (coreOnly) {
        sourceSets.getByName("main").apply {
            manifest.srcFile("src/core/AndroidManifest.xml")
            java.directories.clear()
            kotlin.directories.clear()
            assets.directories.clear()
            res.directories.clear()
            providers.gradleProperty("coreLibDir").orNull?.let {
                jniLibs.directories.clear()
                jniLibs.srcDir(it)
            }
        }
        packaging.jniLibs.excludes += "**/libclashdup.so"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    packaging {
        jniLibs {
            useLegacyPackaging = true
            keepDebugSymbols += "**/libmihomo.so"
        }
    }

    signingConfigs {
        if (hasReleaseKeystore) {
            create("release") {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword", "")
                keyAlias = keystoreProps.getProperty("keyAlias", "")
                keyPassword = keystoreProps.getProperty("keyPassword", "")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // 正式发版请在 android/keystore.properties 配置独立签名（不提交入库）；本地开发默认回退 debug 签名
            signingConfig = if (hasReleaseKeystore) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
        }
    }

    lint {
        abortOnError = false
        checkReleaseBuilds = false
    }
}

dependencies {
    if (!coreOnly) {
        implementation("org.yaml:snakeyaml:2.2")
        implementation("com.google.zxing:core:3.5.3")
    }
}
