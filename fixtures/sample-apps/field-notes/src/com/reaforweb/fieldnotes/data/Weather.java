package com.reaforweb.fieldnotes.data;

import retrofit2.http.GET;

/** Nothing calls it. What it asks for is still written in the app. */
public interface Weather {
    @GET("weather/{place}/today")
    String today(String place);
}
