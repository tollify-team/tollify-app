from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('core', '0014_toll_disputes'),
    ]

    operations = [
        migrations.AlterField(
            model_name='tolltransaction',
            name='status',
            field=models.CharField(choices=[('paid', 'Paid'), ('unpaid', 'Unpaid'), ('pending', 'Pending'), ('voided', 'Voided')], default='pending', max_length=10),
        ),
        migrations.AddField(
            model_name='tolltransaction',
            name='voided_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='tolldispute',
            name='voided_toll',
            field=models.BooleanField(default=False),
        ),
    ]