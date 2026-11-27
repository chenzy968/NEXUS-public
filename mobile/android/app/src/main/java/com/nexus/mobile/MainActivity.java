package com.nexus.mobile;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NexusStoragePlugin.class);
        registerPlugin(NexusSyncPlugin.class);
        registerPlugin(NexusHapticsPlugin.class);
        registerPlugin(NexusFocusDndPlugin.class);
        registerPlugin(NexusIncomingPlugin.class);
        registerPlugin(NexusDictationPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
