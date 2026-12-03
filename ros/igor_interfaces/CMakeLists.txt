cmake_minimum_required(VERSION 3.8)
project(igor_interfaces)

find_package(ament_cmake REQUIRED)
find_package(builtin_interfaces REQUIRED)
find_package(rosidl_default_generators REQUIRED)

rosidl_generate_interfaces(${PROJECT_NAME}
  "msg/RobotMove.msg"
  "msg/PlanStep.msg"
  "msg/Plan.msg"
  "msg/Violation.msg"
  "msg/ProofSummary.msg"
  "msg/Verdict.msg"
  "msg/EStop.msg"
  "msg/Heartbeat.msg"
  "msg/ResetRequest.msg"
  "msg/LightState.msg"
  "msg/RobotState.msg"
  "srv/SubmitPlan.srv"
  DEPENDENCIES builtin_interfaces
)

ament_export_dependencies(rosidl_default_runtime)
ament_package()
