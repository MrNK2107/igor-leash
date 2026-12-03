from setuptools import find_packages, setup

package_name = 'igor_gate'

setup(
    name=package_name,
    version='0.1.0',
    packages=find_packages(exclude=['test']),
    data_files=[
        ('share/ament_index/resource_index/packages', ['resource/igor_gate']),
        ('share/igor_gate', ['package.xml']),
    ],
    install_requires=['setuptools'],
    zip_safe=True,
    maintainer='IGOR',
    maintainer_email='igor@example.invalid',
    description='Leash gate: checks signed plans and re-checks S1, S2, S4 and S6.',
    license='MIT',
    tests_require=['pytest'],
    entry_points={
        'console_scripts': ['leash_gate = igor_gate.node:main'],
    },
)
