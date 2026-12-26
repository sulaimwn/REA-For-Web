package com.reaforweb.fieldnotes.data;

import java.io.IOException;
import java.net.URL;

public class WebSender implements Sender {
    private final String server;

    public WebSender(String server) {
        this.server = server;
    }

    @Override
    public void send(String json) {
        try {
            new URL(server + "notes").openConnection().connect();
        } catch (IOException ignored) {
            // Sample app: sync failures are ignored.
        }
    }
}
