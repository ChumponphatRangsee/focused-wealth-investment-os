import unittest
import subprocess
import sys
from tempfile import TemporaryDirectory
from pathlib import Path
from capital_lineage.normalization_journal import LocalCopyJournal

class JournalTests(unittest.TestCase):
    def test_restart_and_verified_release(self):
        with TemporaryDirectory() as tmp:
            path=Path(tmp)/"copy.sqlite3"
            a=LocalCopyJournal(path,initialize=True)
            token=a.reserve("a"*64)
            b=LocalCopyJournal(path)
            self.assertEqual(b.pending(),(token,"a"*64))
            with self.assertRaises(ValueError): b.reserve("b"*64)
            with self.assertRaises(ValueError): b.verify(token,"b"*64)
            self.assertEqual(b.pending(),(token,"a"*64))
            b.verify(token,"a"*64)
            self.assertIsNone(LocalCopyJournal(path).pending())
            b.reserve("b"*64)

    def test_process_terminated_after_reservation(self):
        with TemporaryDirectory() as tmp:
            path=Path(tmp)/"copy.sqlite3"
            LocalCopyJournal(path,initialize=True)
            code=("import os,sys; from capital_lineage.normalization_journal import LocalCopyJournal; "
                  "LocalCopyJournal(sys.argv[1]).reserve('c'*64); os._exit(17)")
            proc=subprocess.run([sys.executable,"-c",code,str(path)],check=False)
            self.assertEqual(proc.returncode,17)
            reopened=LocalCopyJournal(path)
            self.assertEqual(reopened.pending()[1],"c"*64)
            with self.assertRaises(ValueError): reopened.reserve("d"*64)

    def test_missing_journal_not_recreated(self):
        with TemporaryDirectory() as tmp:
            path=Path(tmp)/"copy.sqlite3"
            with self.assertRaises(ValueError): LocalCopyJournal(path)
            self.assertFalse(path.exists())
            LocalCopyJournal(path,initialize=True)
            with self.assertRaises(FileExistsError): LocalCopyJournal(path,initialize=True)

if __name__=="__main__":
    unittest.main()
