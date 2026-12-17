# workflows slice

Workflow graphs and the editor. Owns the `workflows` collection. Validates graphs with the engine's rules (the error names the failing node) and scopes every read to its owner. Web: the workflow list and the one-screen editor (node rail, canvas, inspector), with slots the app fills with other slices' UI. Other slices read workflows only through `findOwned`, passed in by the app.
