"""Login regressions use an isolated database and never contact the cloud."""
import importlib.util
import io
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import urllib.error


class LoginTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.env = patch.dict(os.environ, {
            'BIDZY_DATA_DIR': cls.temp.name,
            'DATABASE_URL': 'sqlite:///' + (Path(cls.temp.name) / 'test.db').as_posix(),
            'ADMIN_PASSWORD': 'test-only-password',
            'ADMIN_EMAIL': 'admin@example.test',
        })
        cls.env.start()
        spec = importlib.util.spec_from_file_location('login_test_api', Path(__file__).resolve().parents[1] / 'api/index.py')
        cls.api = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.api)

    @classmethod
    def tearDownClass(cls):
        cls.api.engine.dispose()
        cls.env.stop()
        cls.temp.cleanup()

    def attempt(self, owner_error, staff_error, email='new@example.test', password='test-only-password'):
        api = self.api
        with api.SessionLocal() as db, patch.object(api, 'authenticate_cloud_owner', side_effect=owner_error), patch.object(api, 'fetch_cloud_account', side_effect=staff_error):
            return api.login(api.LoginIn(email=email, password=password), db)

    def test_first_login_network_failure_is_not_password_error(self):
        with self.assertRaises(self.api.HTTPException) as caught:
            self.attempt(urllib.error.URLError('offline'), urllib.error.URLError('offline'))
        self.assertEqual(caught.exception.status_code, 503)
        self.assertIn('internet', caught.exception.detail)

    def test_missing_account_explains_sync_and_branch(self):
        with self.assertRaises(self.api.HTTPException) as caught:
            self.attempt(urllib.error.HTTPError('', 401, '', {}, None), urllib.error.HTTPError('', 404, '', {}, None))
        self.assertEqual(caught.exception.status_code, 409)
        self.assertIn('branch', caught.exception.detail)

    def test_disabled_device_message_survives(self):
        error = urllib.error.HTTPError('', 403, '', {}, io.BytesIO(b'{"detail":"This laptop has been disabled by the CEO"}'))
        with self.assertRaises(self.api.HTTPException) as caught:
            self.attempt(urllib.error.HTTPError('', 401, '', {}, None), error)
        self.assertEqual(caught.exception.status_code, 403)
        self.assertIn('disabled', caught.exception.detail)

    def test_saved_admin_can_sign_in_offline_with_case_insensitive_email(self):
        result = self.attempt(urllib.error.URLError('offline'), AssertionError('staff cloud should not be called'), email='ADMIN@EXAMPLE.TEST')
        self.assertIn('access_token', result)

    def test_registration_rejection_is_not_treated_as_wrong_admin_password(self):
        api = self.api
        error = urllib.error.HTTPError('', 401, '', {}, io.BytesIO(b'{"detail":"Invalid synchronization credentials"}'))
        with patch.dict(os.environ, {'CLOUD_SYNC_URL': 'https://cloud.example.test', 'DEVICE_CREDENTIAL': 'test-device'}), patch.object(api.urllib.request, 'urlopen', side_effect=error), api.SessionLocal() as db:
            with self.assertRaises(api.HTTPException) as caught:
                api.login(api.LoginIn(email='admin@example.test', password='website-password'), db)
        self.assertEqual(caught.exception.status_code, 503)
        self.assertIn('device registration', caught.exception.detail)

    def test_pending_registration_shows_activation_code_before_password_check(self):
        api = self.api
        response = io.BytesIO(b'{"status":"pending"}')
        with patch.dict(os.environ, {'CLOUD_SYNC_URL': 'https://cloud.example.test', 'DEVICE_CREDENTIAL': 'test-device', 'DEVICE_ACTIVATION_CODE': '123456'}), patch.object(api.urllib.request, 'urlopen', return_value=response) as request, api.SessionLocal() as db:
            with self.assertRaises(api.HTTPException) as caught:
                api.login(api.LoginIn(email='admin@example.test', password='website-password'), db)
        self.assertEqual(caught.exception.status_code, 403)
        self.assertIn('123456', caught.exception.detail)
        self.assertEqual(request.call_count, 1)

    def test_verified_cloud_admin_replaces_fresh_install_placeholder(self):
        api = self.api
        with api.SessionLocal() as db:
            admin = db.scalar(api.select(api.User).where(api.User.role=='admin'))
            original = (admin.name, admin.email, admin.password_hash, admin.must_change_password)
            try:
                with patch.object(api, 'authenticate_cloud_owner', return_value={'name': 'Cloud Owner', 'login': 'owner@example.test', 'role': 'admin'}), patch.object(api, 'fetch_cloud_account', side_effect=AssertionError('Staff lookup must not run')):
                    result = api.login(api.LoginIn(email='owner@example.test', password='verified-cloud-password'), db)
                self.assertEqual(result['user']['role'], 'admin')
                self.assertFalse(result['user']['must_change_password'])
                self.assertTrue(api.pwd.verify('verified-cloud-password', admin.password_hash))
            finally:
                admin.name, admin.email, admin.password_hash, admin.must_change_password = original
                db.commit()

    def test_wrong_password_still_rejected(self):
        with self.assertRaises(self.api.HTTPException) as caught:
            self.attempt(urllib.error.HTTPError('', 401, '', {}, None), None, email='admin@example.test', password='wrong')
        self.assertEqual(caught.exception.status_code, 401)


if __name__ == '__main__':
    unittest.main()
