# Executor view of one robot (map frame, metres and radians).
string robot
float64 x
float64 y
float64 yaw
int32 cell_x
int32 cell_y
uint32 tick
string status              # "idle" | "following" | "holding" | "stopped"
string plan_id
