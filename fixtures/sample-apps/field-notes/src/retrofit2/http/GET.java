package retrofit2.http;

import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;

/** A stand-in for Retrofit's note of the same name. */
@Retention(RetentionPolicy.RUNTIME)
public @interface GET {
    String value();
}
