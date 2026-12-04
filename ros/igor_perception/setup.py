from setuptools import find_packages, setup

package_name = 'igor_perception'

setup(
    name=package_name,
    version='0.1.0',
    packages=find_packages(exclude=['test']),
    data_files=[
        ('share/ament_index/resource_index/packages', ['resource/igor_perception']),
        ('share/igor_perception', ['package.xml']),
    ],
    install_requires=['setuptools'],
    zip_safe=True,
    maintainer='IGOR',
    maintainer_email='igor@example.invalid',
    description='Camera detections of a person become temporary human zones (igor-amr 14.1).',
    license='MIT',
    tests_require=['pytest'],
    entry_points={
        'console_scripts': ['perception_node = igor_perception.node:main'],
    },
)
