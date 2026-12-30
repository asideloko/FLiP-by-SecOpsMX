plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val webDir = rootProject.layout.projectDirectory.dir("../web")
val webAssetsDir = layout.projectDirectory.dir("src/main/assets")

val installWebDependencies by tasks.registering(Exec::class) {
    workingDir(webDir)
    commandLine("npm", "ci", "--no-audit", "--no-fund")
    inputs.file(webDir.file("package.json"))
    inputs.file(webDir.file("package-lock.json"))
    outputs.dir(webDir.dir("node_modules"))
}

val buildWebAssets by tasks.registering(Exec::class) {
    dependsOn(installWebDependencies)
    workingDir(webDir)
    commandLine("npm", "run", "build")
    inputs.dir(webDir.dir("src"))
    inputs.file(webDir.file("index.html"))
    inputs.file(webDir.file("package.json"))
    inputs.file(webDir.file("package-lock.json"))
    inputs.dir(webDir.dir("public"))
    inputs.file(webDir.file("vite.config.js"))
    outputs.dir(webDir.dir("dist"))
}

val packageWebAssets by tasks.registering(Sync::class) {
    dependsOn(buildWebAssets)
    from(webDir.dir("dist"))
    into(webAssetsDir)
}

// F-Droid builds use the already bundled, reviewed web assets and must not
// invoke npm or access the network during the Android build.
val useBundledWebAssets = providers.gradleProperty("flip.useBundledWebAssets")
    .map { it.toBoolean() }
    .getOrElse(false)

if (useBundledWebAssets) {
    val requiredWebEntry = webAssetsDir.file("index.html").asFile
    if (!requiredWebEntry.isFile) {
        throw GradleException(
            "Bundled web assets are missing: ${requiredWebEntry}. " +
                "Include android/app/src/main/assets from the source tree."
        )
    }
} else {
    tasks.named("preBuild").configure {
        dependsOn(packageWebAssets)
    }
}

val signingStorePath = System.getenv("FLIP_KEYSTORE_PATH")
val signingStorePassword = System.getenv("FLIP_KEYSTORE_PASSWORD")
val signingKeyAlias = System.getenv("FLIP_KEY_ALIAS")
val signingKeyPassword = System.getenv("FLIP_KEY_PASSWORD")

val releaseSigningConfigured = listOf(
    signingStorePath,
    signingStorePassword,
    signingKeyAlias,
    signingKeyPassword
).all { !it.isNullOrBlank() }

android {
    namespace = "com.secopsmx.flip"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.secopsmx.flip"
        minSdk = 23
        targetSdk = 35
        versionCode = 10
        versionName = "1.4.0"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    signingConfigs {
        if (releaseSigningConfigured) {
            create("release") {
                storeFile = file(signingStorePath!!)
                storePassword = signingStorePassword
                keyAlias = signingKeyAlias
                keyPassword = signingKeyPassword
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true

            if (releaseSigningConfigured) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(
            org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
        )
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.activity:activity-ktx:1.10.0")
}
