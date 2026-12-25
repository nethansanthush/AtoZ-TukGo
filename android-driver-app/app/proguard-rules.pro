# Keep ProGuard/R8 rules minimal for Step 2 WebView + Bridge
-keepclassmembers class com.atoztukgo.driver.MainActivity$AndroidDriverBridge {
    @android.webkit.JavascriptInterface <methods>;
}
