// The developer's own templates must not reach a test, nor a CLI process it starts.
Reflect.deleteProperty(process.env, "DRUCKFORM_TEMPLATES_DIR");
