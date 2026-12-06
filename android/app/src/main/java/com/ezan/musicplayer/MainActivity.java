package com.ezan.musicplayer;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        takeWidgetAction(getIntent());
        registerPlugin(MusicPlugin.class);
        super.onCreate(savedInstanceState);
        bridge.setWebViewClient(new MediaWebViewClient(bridge));
        // Dark until the page applies its theme (no white flash behind the status bar).
        getWindow().getDecorView().setBackgroundColor(0xFF0E0F13);
        WebView wv = bridge.getWebView();
        // Next song / headset buttons must work while the screen is off or another app is open.
        wv.getSettings().setMediaPlaybackRequiresUserGesture(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) wv.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        takeWidgetAction(intent);
    }

    /** Opened by a widget button while the app was closed: the page plays / skips once it's ready. */
    private void takeWidgetAction(Intent intent) {
        String a = intent != null ? intent.getStringExtra("mpAction") : null;
        if (a == null) return;
        intent.removeExtra("mpAction");
        if (MusicPlugin.alive()) MusicPlugin.emitMedia(a, null);
        else MusicPlugin.pendingAction = a;
    }
}
