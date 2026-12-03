cmake_minimum_required(VERSION 3.8)
project(igor_description)

find_package(ament_cmake REQUIRED)

# Data only: the xacro, the generated URDFs (make ros-urdf) and config/sensors.yaml
# (npm run ros:export). Never edit urdf/generated/ or config/ by hand.
install(DIRECTORY urdf config DESTINATION share/${PROJECT_NAME})

if(BUILD_TESTING)
  find_package(ament_cmake_pytest REQUIRED)
  ament_add_pytest_test(test_urdf test/test_urdf.py
    WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}
    TIMEOUT 120)
endif()

ament_package()
