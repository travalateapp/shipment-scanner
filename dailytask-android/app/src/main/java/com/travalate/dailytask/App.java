package com.travalate.dailytask;

import android.app.Application;

/** Starts push notifications as soon as the app's process starts (also when a push wakes a closed app). */
public class App extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        Push.init(this);
    }
}
