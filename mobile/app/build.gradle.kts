import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val localProps = Properties().apply {
    val f = rootProject.file("local.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

fun signingProp(key: String, fallback: String = ""): String {
    return (System.getenv(key) ?: localProps.getProperty(key) ?: fallback).trim()
}

android {
    namespace = "com.princevadukul.lyricfloat"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.princevadukul.lyricfloat"
        minSdk = 26
        targetSdk = 34
        versionCode = 2
        versionName = "1.1.0"
    }

    signingConfigs {
        create("release") {
            storeFile = file("../lyricfloat-release.jks")
            storePassword = signingProp("LYRICFLOAT_STORE_PASSWORD")
            keyAlias = signingProp("LYRICFLOAT_KEY_ALIAS", "lyricfloat")
            keyPassword = signingProp("LYRICFLOAT_KEY_PASSWORD")
            enableV1Signing = true
            enableV2Signing = true
            enableV3Signing = true
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
}
