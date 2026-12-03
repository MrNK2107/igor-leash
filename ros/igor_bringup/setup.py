from glob import glob

from setuptools import find_packages, setup

package_name = 'igor_bringup'

setup(
    name=package_name,
    version='0.1.0',
    packages=find_packages(exclude=['test']),
    data_files=[
        ('share/ament_index/resource_index/packages', ['resource/igor_bringup']),
        ('share/igor_bringup', ['package.xml']),
        ('share/igor_bringup/launch', glob('launch/*.launch.py')),
        ('share/igor_bringup/config', glob('config/*')),
        ('share/igor_bringup/demo', glob('demo/*')),
    ],
    install_requires=['setuptools'],
    zip_safe=True,
    maintainer='IGOR',
    maintainer_email='igor@example.invalid',
    description='Launch files for the IGOR ROS 2 stack.',
    license='MIT',
    tests_require=['pytest'],
    entry_points={
        'console_scripts': [
            'battery_relay = igor_bringup.battery_relay:main',
            'light_driver = igor_bringup.light_driver:main',
            'teleop_standin = igor_bringup.teleop_standin:main',
            'leash_off_publisher = igor_bringup.leash_off_publisher:main',
            'ui_relay = igor_bringup.ui_relay:main',
        ],
    },
)
