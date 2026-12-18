package io.github.jedela.lifelogsync

import android.app.Activity
import android.os.Bundle
import android.widget.TextView

/** Shown by Health Connect when you ask why this app wants access. */
class PrivacyActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(TextView(this).apply {
            textSize = 17f
            setPadding(56, 120, 56, 56)
            setTextColor(0xFF3A0D24.toInt())
            text = "Life log sync reads your sleep, steps and heart rate from Health Connect " +
                "and hands them straight to Life log on this phone.\n\n" +
                "Nothing is sent anywhere else, nothing is stored by this app, and it never writes to Health Connect."
        })
        window.decorView.setBackgroundColor(0xFFFFF4F8.toInt())
    }
}
