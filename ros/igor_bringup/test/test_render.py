"""Render-mode helper (run 59b): software is the default and sets llvmpipe; gpu sets nothing."""

import pytest
from igor_bringup.render import parse_render, render_env, render_log_line


def test_software_forces_llvmpipe():
    assert render_env('software') == {
        'LIBGL_ALWAYS_SOFTWARE': '1',
        'GALLIUM_DRIVER': 'llvmpipe',
        'MESA_LOADER_DRIVER_OVERRIDE': 'llvmpipe',
    }


def test_gpu_adds_nothing():
    assert render_env('gpu') == {}


def test_case_and_space_are_forgiven_and_unknown_is_rejected():
    assert parse_render(' Software ') == 'software'
    with pytest.raises(ValueError):
        parse_render('cuda')
    with pytest.raises(ValueError):
        render_env('')


def test_log_lines_are_the_documented_ones():
    assert render_log_line('software') == 'IGOR sim: render=software (llvmpipe)'
    assert render_log_line('gpu') == 'IGOR sim: render=gpu'


def test_env_copy_is_not_shared():
    render_env('software')['X'] = '1'
    assert 'X' not in render_env('software')
