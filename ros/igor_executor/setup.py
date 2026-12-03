from setuptools import find_packages, setup

package_name = 'igor_executor'

setup(
    name=package_name,
    version='0.1.0',
    packages=find_packages(exclude=['test']),
    data_files=[
        ('share/ament_index/resource_index/packages', ['resource/igor_executor']),
        ('share/igor_executor', ['package.xml']),
    ],
    install_requires=['setuptools'],
    zip_safe=True,
    maintainer='IGOR',
    maintainer_email='igor@example.invalid',
    description='Executor: follows gated per-tick waypoints with a tick barrier.',
    license='MIT',
    tests_require=['pytest'],
    entry_points={
        'console_scripts': [
            'igor_executor = igor_executor.node:main',
            'fake_robots = igor_executor.fake_robots:main',
        ],
    },
)
