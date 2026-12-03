# Emergency stop. On /igor/estop_request anyone may engage (never release); on /igor/estop
# the gate republishes the latched state (transient-local).
bool engaged
string reason
string source
builtin_interfaces/Time stamp
