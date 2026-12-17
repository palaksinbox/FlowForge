# webhooks slice

Secret URLs that start runs from outside. Owns the `webhooks` collection (one 32-byte token per workflow, rotatable). The public endpoint compares tokens in constant time and answers 404 for both a wrong token and an unknown workflow. It starts runs through the `RunStarter` port, which the app wires to the runs slice. Web: the URL panel shown in the inspector for webhook nodes.
