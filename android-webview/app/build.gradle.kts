plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.android")
}

val appVersionName: String = (project.findProperty("appVersionName") as String?) ?: "6.0.0"
val appVersionCode: Int = (project.findProperty("appVersionCode") as String?)?.toIntOrNull() ?: 7
val webAppUrl: String = (project.findProperty("webAppUrl") as String?)
  ?: "https://siaamstore.pages.dev"

android {
  namespace = "com.siaamstore.webview"
  compileSdk = 35

  defaultConfig {
    applicationId = "com.siaamstore.webview"
    minSdk = 24
    targetSdk = 35
    versionCode = appVersionCode
    versionName = appVersionName

    buildConfigField("String", "WEB_APP_URL", "\"${webAppUrl.replace("\"", "\\\"")}\"")
  }

  signingConfigs {
    create("release") {
      val ksPath = project.findProperty("keystoreFile") as String?
      if (!ksPath.isNullOrBlank() && file(ksPath).exists()) {
        storeFile = file(ksPath)
        storePassword = (project.findProperty("keystorePassword") as String?) ?: ""
        keyAlias = (project.findProperty("keyAlias") as String?) ?: ""
        keyPassword = (project.findProperty("keyPassword") as String?) ?: ""
      }
    }
  }

  buildTypes {
    release {
      isMinifyEnabled = false
      proguardFiles(
        getDefaultProguardFile("proguard-android-optimize.txt"),
        "proguard-rules.pro"
      )
      val releaseSigning = signingConfigs.getByName("release")
      if (releaseSigning.storeFile != null) {
        signingConfig = releaseSigning
      }
    }
    debug {
      isMinifyEnabled = false
    }
  }

  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }

  kotlinOptions {
    jvmTarget = "17"
  }

  buildFeatures {
    buildConfig = true
  }
}

dependencies {
  implementation("androidx.core:core-ktx:1.15.0")
  implementation("androidx.appcompat:appcompat:1.7.0")
  implementation("androidx.activity:activity-ktx:1.9.3")
  implementation("androidx.browser:browser:1.8.0")
}
