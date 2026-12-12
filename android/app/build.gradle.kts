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

tasks.named("preBuild").configure {
    dependsOn(packageWebAssets)
}

android {
    namespace = "com.secopsmx.flip"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.secopsmx.flip"
        minSdk = 23
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildTypes {
        release {
            isMinifyEnabled = false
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
