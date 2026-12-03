from setuptools import find_packages, setup

package_name = 'igor_monitor'

setup(
    name=package_name,
    version='0.1.0',
    packages=find_packages(exclude=['test']),
    data_files=[
        ('share/ament_index/resource_index/packages', ['resource/igor_monitor']),
        ('share/igor_monitor', ['package.xml']),
    ],
    install_requires=['setuptools'],
    zip_safe=True,
    maintainer='IGOR',
    maintainer_email='igor@example.invalid',
    description='Runtime monitor: the only writer of cmd_vel_safe; stops unsafe robots.',
    license='MIT',
    tests_require=['pytest'],
    entry_points={
        'console_scripts': ['igor_monitor = igor_monitor.node:main'],
    },
)
